import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  CallStatus,
  CallType,
  ChatSummary,
  MessageItem,
  ReplyPreview,
  UserPublic,
  WsClientEvent,
  WsServerEvent,
} from './src/shared/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const DATA_DIR = path.resolve(__dirname, 'data');
const AUDIO_DIR = path.resolve(DATA_DIR, 'audio');
const STORE_FILE = path.resolve(DATA_DIR, 'mamad_chat_store.json');
const GENERAL_CHAT_ID = 'general-room';

const ALLOWED_AVATAR_COLORS = [
  '#0F766E',
  '#0369A1',
  '#1D4ED8',
  '#4338CA',
  '#6D28D9',
  '#BE123C',
  '#B45309',
  '#15803D',
  '#334155',
];

const MIME_TO_EXT: Record<string, string> = {
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
};

const MAX_AUDIO_BYTES = 7 * 1024 * 1024;
const MAX_TEXT_LENGTH = 4000;
const LOGIN_REGEX = /^[a-z0-9_.-]{3,32}$/;

interface StoredUser {
  id: string;
  name: string;
  login: string;
  passwordHash: string;
  passwordSalt: string;
  avatarColor: string;
  bio: string;
  createdAt: number;
  lastSeen: number;
}

interface StoredSession {
  tokenHash: string;
  userId: string;
  createdAt: number;
}

interface StoredChat {
  id: string;
  type: 'general' | 'direct';
  title: string;
  memberIds: string[];
  createdAt: number;
}

interface StoredAudio {
  id: string;
  chatId: string;
  uploaderId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  createdAt: number;
}

interface StoreData {
  users: StoredUser[];
  sessions: StoredSession[];
  chats: StoredChat[];
  messages: MessageItem[];
  audioFiles: Record<string, StoredAudio>;
}

interface ActiveCall {
  callId: string;
  chatId: string;
  callerId: string;
  calleeId: string;
  callType: CallType;
  startedAt: number;
  answeredAt?: number;
}

interface AuthenticatedSocket extends WebSocket {
  userId?: string;
  isAlive?: boolean;
}

interface AuthedRequest extends Request {
  user?: StoredUser;
  tokenHash?: string;
}

function ensureDirectories(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
}

function defaultStore(): StoreData {
  return {
    users: [],
    sessions: [],
    chats: [
      {
        id: GENERAL_CHAT_ID,
        type: 'general',
        title: 'Общий чат',
        memberIds: [],
        createdAt: Date.now(),
      },
    ],
    messages: [],
    audioFiles: {},
  };
}

function loadStore(): StoreData {
  ensureDirectories();
  try {
    if (!fs.existsSync(STORE_FILE)) {
      const initial = defaultStore();
      saveStoreSync(initial);
      return initial;
    }
    const raw = fs.readFileSync(STORE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    const store: StoreData = {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      chats: Array.isArray(parsed.chats) ? parsed.chats : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      audioFiles: parsed.audioFiles && typeof parsed.audioFiles === 'object' ? parsed.audioFiles : {},
    };
    if (!store.chats.some((c) => c.id === GENERAL_CHAT_ID)) {
      store.chats.unshift({
        id: GENERAL_CHAT_ID,
        type: 'general',
        title: 'Общий чат',
        memberIds: store.users.map((u) => u.id),
        createdAt: Date.now(),
      });
    }
    return store;
  } catch {
    return defaultStore();
  }
}

let saveTimer: NodeJS.Timeout | null = null;

function saveStoreSync(data: StoreData): void {
  ensureDirectories();
  const tmpFile = `${STORE_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data), 'utf-8');
  fs.renameSync(tmpFile, STORE_FILE);
}

function scheduleSave(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      saveStoreSync(store);
    } catch (err) {
      console.error('Ошибка сохранения хранилища:', err);
    }
  }, 150);
}

const store = loadStore();

// Active WebSocket connections per user ID
const socketsByUser = new Map<string, Set<AuthenticatedSocket>>();
// Active WebRTC calls
const activeCalls = new Map<string, ActiveCall>();
// Auth rate limiting per IP
const rateBuckets = new Map<string, number[]>();

function checkRateLimit(ip: string, limit = 25, windowMs = 60_000): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(ip) || [];
  const active = prev.filter((ts) => now - ts < windowMs);
  if (active.length >= limit) {
    rateBuckets.set(ip, active);
    return false;
  }
  active.push(now);
  rateBuckets.set(ip, active);
  return true;
}

function normalizeLogin(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

function hashPassword(password: string, saltHex: string): string {
  return crypto.scryptSync(password, saltHex, 64).toString('hex');
}

function verifyPassword(password: string, saltHex: string, expectedHex: string): boolean {
  try {
    const derived = crypto.scryptSync(password, saltHex, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length >= 20 ? token : null;
}

function getUserById(userId: string): StoredUser | undefined {
  return store.users.find((u) => u.id === userId);
}

function getUserByToken(token: string): { user: StoredUser; tokenHash: string } | null {
  const tokenHash = hashToken(token);
  const session = store.sessions.find((s) => s.tokenHash === tokenHash);
  if (!session) return null;
  const user = getUserById(session.userId);
  if (!user) return null;
  return { user, tokenHash };
}

function isUserOnline(userId: string): boolean {
  const set = socketsByUser.get(userId);
  return Boolean(set && set.size > 0);
}

function toPublicUser(user: StoredUser): UserPublic {
  return {
    id: user.id,
    name: user.name,
    login: user.login,
    avatarColor: user.avatarColor,
    bio: user.bio,
    createdAt: user.createdAt,
    lastSeen: user.lastSeen,
    online: isUserOnline(user.id),
  };
}

function getGeneralChat(): StoredChat {
  let chat = store.chats.find((c) => c.id === GENERAL_CHAT_ID);
  if (!chat) {
    chat = {
      id: GENERAL_CHAT_ID,
      type: 'general',
      title: 'Общий чат',
      memberIds: store.users.map((u) => u.id),
      createdAt: Date.now(),
    };
    store.chats.unshift(chat);
  }
  return chat;
}

function isMemberOfChat(chat: StoredChat, userId: string): boolean {
  if (chat.type === 'general') return true;
  return chat.memberIds.includes(userId);
}

function enrichMessage(msg: MessageItem): MessageItem {
  const sender = getUserById(msg.senderId);
  return {
    ...msg,
    senderName: sender?.name || 'Пользователь',
    senderColor: sender?.avatarColor || '#0F766E',
  };
}

function buildReplyPreview(chatId: string, replyToId?: string): ReplyPreview | undefined {
  if (!replyToId || typeof replyToId !== 'string') return undefined;
  const target = store.messages.find((m) => m.id === replyToId && m.chatId === chatId);
  if (!target || target.deleted) return undefined;
  const sender = getUserById(target.senderId);
  return {
    id: target.id,
    senderName: sender?.name || 'Пользователь',
    kind: target.kind,
    text:
      target.kind === 'voice'
        ? 'Голосовое сообщение'
        : target.kind === 'call'
          ? 'Звонок'
          : target.text.slice(0, 120),
  };
}

function buildChatSummary(chat: StoredChat, viewerId: string): ChatSummary {
  const chatMessages = store.messages.filter((m) => m.chatId === chat.id);
  const lastMsgRaw = chatMessages.length > 0 ? chatMessages[chatMessages.length - 1] : undefined;
  const unreadCount = chatMessages.reduce((acc, m) => {
    if (m.senderId === viewerId || m.deleted) return acc;
    if (!m.readBy.includes(viewerId)) return acc + 1;
    return acc;
  }, 0);

  if (chat.type === 'general') {
    return {
      id: chat.id,
      type: 'general',
      title: chat.title,
      memberIds: store.users.map((u) => u.id),
      lastMessage: lastMsgRaw ? enrichMessage(lastMsgRaw) : undefined,
      unreadCount,
      memberCount: store.users.length,
      createdAt: chat.createdAt,
    };
  }

  const peerId = chat.memberIds.find((id) => id !== viewerId) || viewerId;
  const peerUser = getUserById(peerId);
  return {
    id: chat.id,
    type: 'direct',
    title: peerUser ? peerUser.name : 'Чат',
    memberIds: [...chat.memberIds],
    peer: peerUser ? toPublicUser(peerUser) : undefined,
    lastMessage: lastMsgRaw ? enrichMessage(lastMsgRaw) : undefined,
    unreadCount,
    memberCount: chat.memberIds.length,
    createdAt: chat.createdAt,
  };
}

function getUserChatSummaries(userId: string): ChatSummary[] {
  const summaries = store.chats
    .filter((c) => isMemberOfChat(c, userId))
    .map((c) => buildChatSummary(c, userId));

  summaries.sort((a, b) => {
    const tA = a.lastMessage?.createdAt ?? a.createdAt;
    const tB = b.lastMessage?.createdAt ?? b.createdAt;
    return tB - tA;
  });
  return summaries;
}

function sendJsonToSocket(ws: WebSocket, event: WsServerEvent): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(event));
  }
}

function emitToUser(userId: string, event: WsServerEvent): void {
  const set = socketsByUser.get(userId);
  if (!set) return;
  for (const sock of set) {
    sendJsonToSocket(sock, event);
  }
}

function emitToAll(event: WsServerEvent, excludeUserId?: string): void {
  for (const [uid, set] of socketsByUser.entries()) {
    if (excludeUserId && uid === excludeUserId) continue;
    for (const sock of set) {
      sendJsonToSocket(sock, event);
    }
  }
}

function emitToChat(chat: StoredChat, event: WsServerEvent, excludeUserId?: string): void {
  if (chat.type === 'general') {
    emitToAll(event, excludeUserId);
    return;
  }
  for (const memberId of chat.memberIds) {
    if (excludeUserId && memberId === excludeUserId) continue;
    emitToUser(memberId, event);
  }
}

function notifyChatSummaryToMembers(chat: StoredChat): void {
  if (chat.type === 'general') {
    for (const userId of socketsByUser.keys()) {
      emitToUser(userId, {
        type: 'chat:updated',
        chat: buildChatSummary(chat, userId),
      });
    }
    return;
  }
  for (const memberId of chat.memberIds) {
    emitToUser(memberId, {
      type: 'chat:updated',
      chat: buildChatSummary(chat, memberId),
    });
  }
}

function findOrCreateDirectChat(userA: string, userB: string): StoredChat {
  const sorted = [userA, userB].sort();
  const existing = store.chats.find(
    (c) =>
      c.type === 'direct' &&
      c.memberIds.length === 2 &&
      c.memberIds[0] === sorted[0] &&
      c.memberIds[1] === sorted[1]
  );
  if (existing) return existing;

  const created: StoredChat = {
    id: crypto.randomUUID(),
    type: 'direct',
    title: 'Личный чат',
    memberIds: sorted,
    createdAt: Date.now(),
  };
  store.chats.push(created);
  scheduleSave();
  return created;
}

function createCallLogMessage(
  chatId: string,
  senderId: string,
  callType: CallType,
  callStatus: CallStatus,
  callDurationSec = 0
): void {
  const chat = store.chats.find((c) => c.id === chatId);
  if (!chat) return;

  const label = callType === 'video' ? 'Видеозвонок' : 'Аудиозвонок';
  const msg: MessageItem = {
    id: crypto.randomUUID(),
    chatId,
    senderId,
    kind: 'call',
    text: label,
    callType,
    callStatus,
    callDurationSec: callDurationSec > 0 ? Math.round(callDurationSec) : 0,
    createdAt: Date.now(),
    readBy: [senderId],
  };

  store.messages.push(msg);
  scheduleSave();

  const enriched = enrichMessage(msg);
  emitToChat(chat, { type: 'message:new', chatId: chat.id, message: enriched });
  notifyChatSummaryToMembers(chat);
}

function getBaseMime(raw: string): string {
  if (typeof raw !== 'string') return '';
  return raw.split(';')[0].trim().toLowerCase();
}

function safeAudioPath(filename: string): string | null {
  if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
    return null;
  }
  const resolved = path.resolve(AUDIO_DIR, filename);
  if (!resolved.startsWith(AUDIO_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Требуется вход в аккаунт' });
    return;
  }
  const auth = getUserByToken(token);
  if (!auth) {
    res.status(401).json({ error: 'Сессия недействительна. Войдите снова' });
    return;
  }
  req.user = auth.user;
  req.tokenHash = auth.tokenHash;
  next();
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  // Basic security headers for iframe-compatible deployment
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, usersCount: store.users.length });
  });

  // Register
  app.post('/api/auth/register', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'Слишком много попыток. Подождите минуту' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const login = normalizeLogin(req.body?.login);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2 || name.length > 60) {
      res.status(400).json({ error: 'Имя должно содержать от 2 до 60 символов' });
      return;
    }
    if (!LOGIN_REGEX.test(login)) {
      res.status(400).json({
        error: 'Логин: от 3 до 32 символов (латиница, цифры, точки, подчёркивания, дефис)',
      });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Пароль должен содержать не менее 6 символов' });
      return;
    }
    if (store.users.some((u) => u.login === login)) {
      res.status(409).json({ error: 'Этот логин уже занят. Выберите другой' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(password, salt);
    const avatarColor =
      ALLOWED_AVATAR_COLORS[store.users.length % ALLOWED_AVATAR_COLORS.length];
    const now = Date.now();

    const newUser: StoredUser = {
      id: crypto.randomUUID(),
      name,
      login,
      passwordHash,
      passwordSalt: salt,
      avatarColor,
      bio: '',
      createdAt: now,
      lastSeen: now,
    };

    store.users.push(newUser);
    const general = getGeneralChat();
    if (!general.memberIds.includes(newUser.id)) {
      general.memberIds.push(newUser.id);
    }

    const rawToken = crypto.randomBytes(32).toString('base64url');
    store.sessions.push({
      tokenHash: hashToken(rawToken),
      userId: newUser.id,
      createdAt: now,
    });
    scheduleSave();

    // Update general chat member count for connected users
    notifyChatSummaryToMembers(general);

    res.status(201).json({
      token: rawToken,
      user: toPublicUser(newUser),
    });
  });

  // Login
  app.post('/api/auth/login', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'Слишком много попыток. Подождите минуту' });
      return;
    }

    const login = normalizeLogin(req.body?.login);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!login || !password) {
      res.status(400).json({ error: 'Введите логин и пароль' });
      return;
    }

    const user = store.users.find((u) => u.login === login);
    if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      res.status(401).json({ error: 'Неверный логин или пароль' });
      return;
    }

    user.lastSeen = Date.now();
    const rawToken = crypto.randomBytes(32).toString('base64url');
    store.sessions.push({
      tokenHash: hashToken(rawToken),
      userId: user.id,
      createdAt: Date.now(),
    });
    scheduleSave();

    res.json({
      token: rawToken,
      user: toPublicUser(user),
    });
  });

  // Logout
  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.tokenHash) {
      store.sessions = store.sessions.filter((s) => s.tokenHash !== req.tokenHash);
      scheduleSave();
    }
    res.json({ ok: true });
  });

  // Current user profile
  app.get('/api/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: toPublicUser(req.user!) });
  });

  // Update profile
  app.patch('/api/me', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    if (typeof req.body?.name === 'string') {
      const name = req.body.name.trim();
      if (name.length < 2 || name.length > 60) {
        res.status(400).json({ error: 'Имя должно содержать от 2 до 60 символов' });
        return;
      }
      user.name = name;
    }
    if (typeof req.body?.bio === 'string') {
      user.bio = req.body.bio.trim().slice(0, 160);
    }
    if (
      typeof req.body?.avatarColor === 'string' &&
      ALLOWED_AVATAR_COLORS.includes(req.body.avatarColor)
    ) {
      user.avatarColor = req.body.avatarColor;
    }
    scheduleSave();

    const pub = toPublicUser(user);
    emitToAll({ type: 'user:updated', user: pub });
    // Refresh direct chat titles for peers
    for (const chat of store.chats) {
      if (chat.type === 'direct' && chat.memberIds.includes(user.id)) {
        notifyChatSummaryToMembers(chat);
      }
    }

    res.json({ user: pub });
  });

  // Search users
  app.get('/api/users', requireAuth, (req: AuthedRequest, res) => {
    const me = req.user!;
    const query = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const matched = store.users
      .filter((u) => u.id !== me.id)
      .filter((u) => {
        if (!query) return true;
        return u.name.toLowerCase().includes(query) || u.login.toLowerCase().includes(query);
      })
      .sort((a, b) => {
        const aOn = isUserOnline(a.id) ? 1 : 0;
        const bOn = isUserOnline(b.id) ? 1 : 0;
        if (aOn !== bOn) return bOn - aOn;
        return a.name.localeCompare(b.name, 'ru');
      })
      .slice(0, 50)
      .map(toPublicUser);

    res.json({ users: matched });
  });

  // List chats
  app.get('/api/chats', requireAuth, (req: AuthedRequest, res) => {
    res.json({ chats: getUserChatSummaries(req.user!.id) });
  });

  // Create or open direct chat
  app.post('/api/chats/direct', requireAuth, (req: AuthedRequest, res) => {
    const me = req.user!;
    const targetUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
    if (!targetUserId || targetUserId === me.id) {
      res.status(400).json({ error: 'Выберите другого пользователя' });
      return;
    }
    const targetUser = getUserById(targetUserId);
    if (!targetUser) {
      res.status(404).json({ error: 'Пользователь не найден' });
      return;
    }

    const chat = findOrCreateDirectChat(me.id, targetUserId);
    notifyChatSummaryToMembers(chat);
    res.json({ chat: buildChatSummary(chat, me.id) });
  });

  // Fetch messages in a chat
  app.get('/api/chats/:chatId/messages', requireAuth, (req: AuthedRequest, res) => {
    const me = req.user!;
    const chatId = req.params.chatId;
    const chat = store.chats.find((c) => c.id === chatId);
    if (!chat || !isMemberOfChat(chat, me.id)) {
      res.status(404).json({ error: 'Чат не найден' });
      return;
    }

    const limitParam = Number(req.query.limit || 100);
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 200) : 100;
    const before = Number(req.query.before || 0);

    let list = store.messages.filter((m) => m.chatId === chatId);
    if (Number.isFinite(before) && before > 0) {
      list = list.filter((m) => m.createdAt < before);
    }
    const sliced = list.slice(-limit).map(enrichMessage);
    res.json({ messages: sliced, hasMore: list.length > limit });
  });

  // Upload voice message
  app.post('/api/chats/:chatId/voice', requireAuth, (req: AuthedRequest, res) => {
    const me = req.user!;
    const chatId = req.params.chatId;
    const chat = store.chats.find((c) => c.id === chatId);
    if (!chat || !isMemberOfChat(chat, me.id)) {
      res.status(404).json({ error: 'Чат не найден' });
      return;
    }

    const rawBase64 = typeof req.body?.base64 === 'string' ? req.body.base64 : '';
    const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType : '';
    const baseMime = getBaseMime(rawMime);
    const ext = MIME_TO_EXT[baseMime];
    if (!ext) {
      res.status(400).json({ error: 'Неподдерживаемый формат аудио' });
      return;
    }

    const cleanBase64 = rawBase64.includes(',') ? rawBase64.split(',')[1] : rawBase64;
    if (!cleanBase64) {
      res.status(400).json({ error: 'Пустое голосовое сообщение' });
      return;
    }

    let audioBuffer: Buffer;
    try {
      audioBuffer = Buffer.from(cleanBase64, 'base64');
    } catch {
      res.status(400).json({ error: 'Некорректные аудиоданные' });
      return;
    }

    if (audioBuffer.length < 100 || audioBuffer.length > MAX_AUDIO_BYTES) {
      res.status(400).json({ error: 'Недопустимый размер аудиофайла (до 7 МБ)' });
      return;
    }

    const durationRaw = Number(req.body?.durationSec || 0);
    const durationSec = Number.isFinite(durationRaw)
      ? Math.max(1, Math.min(600, Math.round(durationRaw * 10) / 10))
      : 1;

    const rawWave = Array.isArray(req.body?.waveform) ? req.body.waveform : [];
    const waveform = rawWave
      .slice(0, 48)
      .map((v: unknown) => {
        const n = Number(v);
        if (!Number.isFinite(n)) return 0.2;
        return Math.max(0.08, Math.min(1, Math.round(n * 100) / 100));
      });

    const clientId =
      typeof req.body?.clientId === 'string' ? req.body.clientId.slice(0, 80) : undefined;
    if (clientId) {
      const dup = store.messages.find(
        (m) => m.chatId === chatId && m.senderId === me.id && m.clientId === clientId
      );
      if (dup) {
        res.json({ message: enrichMessage(dup) });
        return;
      }
    }

    const audioId = crypto.randomUUID();
    const filename = `${audioId}${ext}`;
    const targetPath = safeAudioPath(filename);
    if (!targetPath) {
      res.status(400).json({ error: 'Некорректное имя файла' });
      return;
    }

    ensureDirectories();
    fs.writeFileSync(targetPath, audioBuffer);

    const now = Date.now();
    store.audioFiles[audioId] = {
      id: audioId,
      chatId,
      uploaderId: me.id,
      filename,
      mimeType: baseMime,
      sizeBytes: audioBuffer.length,
      durationSec,
      createdAt: now,
    };

    const replyToId =
      typeof req.body?.replyToId === 'string' ? req.body.replyToId : undefined;
    const message: MessageItem = {
      id: crypto.randomUUID(),
      clientId,
      chatId,
      senderId: me.id,
      kind: 'voice',
      text: 'Голосовое сообщение',
      replyToId,
      replyPreview: buildReplyPreview(chatId, replyToId),
      audioId,
      audioMime: baseMime,
      durationSec,
      waveform: waveform.length > 0 ? waveform : Array.from({ length: 28 }, () => 0.35),
      createdAt: now,
      readBy: [me.id],
    };

    store.messages.push(message);
    scheduleSave();

    const enriched = enrichMessage(message);
    emitToChat(chat, { type: 'message:new', chatId, message: enriched });
    notifyChatSummaryToMembers(chat);

    res.status(201).json({ message: enriched });
  });

  // Download voice message securely (requires Bearer auth + chat membership)
  app.get('/api/audio/:audioId', requireAuth, (req: AuthedRequest, res) => {
    const me = req.user!;
    const audioId = req.params.audioId;
    const meta = store.audioFiles[audioId];
    if (!meta) {
      res.status(404).json({ error: 'Аудиофайл не найден' });
      return;
    }
    const chat = store.chats.find((c) => c.id === meta.chatId);
    if (!chat || !isMemberOfChat(chat, me.id)) {
      res.status(403).json({ error: 'Нет доступа к этому файлу' });
      return;
    }

    const filePath = safeAudioPath(meta.filename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Файл отсутствует на сервере' });
      return;
    }

    res.setHeader('Content-Type', meta.mimeType);
    res.setHeader('Content-Length', String(meta.sizeBytes));
    res.setHeader('Cache-Control', 'private, max-age=86400');
    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
  });

  // Mount Vite middleware in dev or serve built assets in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path === '/ws') {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 512 * 1024 });

  // Heartbeat to prune disconnected mobile Chrome tabs
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const sock = client as AuthenticatedSocket;
      if (sock.isAlive === false) {
        sock.terminate();
        continue;
      }
      sock.isAlive = false;
      sock.ping();
    }
  }, 30_000);

  wss.on('close', () => clearInterval(heartbeat));

  wss.on('connection', (rawSocket) => {
    const ws = rawSocket as AuthenticatedSocket;
    ws.isAlive = true;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const authTimeout = setTimeout(() => {
      if (!ws.userId) {
        sendJsonToSocket(ws, { type: 'auth:error', error: 'Время авторизации истекло' });
        ws.close(4001, 'Auth timeout');
      }
    }, 10_000);

    ws.on('message', (data) => {
      let evt: WsClientEvent;
      try {
        const text = typeof data === 'string' ? data : data.toString('utf-8');
        evt = JSON.parse(text) as WsClientEvent;
      } catch {
        return;
      }
      if (!evt || typeof evt !== 'object' || typeof evt.type !== 'string') return;

      // Authenticate first
      if (!ws.userId) {
        if (evt.type !== 'auth' || typeof evt.token !== 'string') {
          sendJsonToSocket(ws, { type: 'auth:error', error: 'Требуется авторизация' });
          return;
        }
        const auth = getUserByToken(evt.token);
        if (!auth) {
          sendJsonToSocket(ws, { type: 'auth:error', error: 'Недействительный токен сессии' });
          ws.close(4003, 'Invalid token');
          return;
        }
        clearTimeout(authTimeout);
        const uid = auth.user.id;
        ws.userId = uid;

        const wasOnline = isUserOnline(uid);
        let set = socketsByUser.get(uid);
        if (!set) {
          set = new Set();
          socketsByUser.set(uid, set);
        }
        set.add(ws);
        auth.user.lastSeen = Date.now();
        scheduleSave();

        sendJsonToSocket(ws, {
          type: 'auth:ok',
          payload: {
            me: toPublicUser(auth.user),
            chats: getUserChatSummaries(uid),
            onlineUserIds: Array.from(socketsByUser.keys()),
          },
        });

        if (!wasOnline) {
          emitToAll(
            { type: 'presence:update', userId: uid, online: true, lastSeen: auth.user.lastSeen },
            uid
          );
        }
        return;
      }

      const userId = ws.userId;
      const me = getUserById(userId);
      if (!me) return;

      switch (evt.type) {
        case 'chat:send': {
          const chat = store.chats.find((c) => c.id === evt.chatId);
          if (!chat || !isMemberOfChat(chat, userId)) return;
          const text = typeof evt.text === 'string' ? evt.text.trim() : '';
          if (!text || text.length > MAX_TEXT_LENGTH) return;
          const clientId =
            typeof evt.clientId === 'string' ? evt.clientId.slice(0, 80) : undefined;
          if (clientId) {
            const exists = store.messages.find(
              (m) => m.chatId === chat.id && m.senderId === userId && m.clientId === clientId
            );
            if (exists) return;
          }

          const message: MessageItem = {
            id: crypto.randomUUID(),
            clientId,
            chatId: chat.id,
            senderId: userId,
            kind: 'text',
            text,
            replyToId: typeof evt.replyToId === 'string' ? evt.replyToId : undefined,
            replyPreview: buildReplyPreview(chat.id, evt.replyToId),
            createdAt: Date.now(),
            readBy: [userId],
          };

          store.messages.push(message);
          scheduleSave();

          const enriched = enrichMessage(message);
          emitToChat(chat, { type: 'message:new', chatId: chat.id, message: enriched });
          notifyChatSummaryToMembers(chat);
          break;
        }

        case 'chat:typing': {
          const chat = store.chats.find((c) => c.id === evt.chatId);
          if (!chat || !isMemberOfChat(chat, userId)) return;
          emitToChat(
            chat,
            {
              type: 'typing:update',
              chatId: chat.id,
              userId,
              userName: me.name,
              isTyping: Boolean(evt.isTyping),
            },
            userId
          );
          break;
        }

        case 'chat:read': {
          const chat = store.chats.find((c) => c.id === evt.chatId);
          if (!chat || !isMemberOfChat(chat, userId)) return;
          let changed = false;
          let maxTs = 0;
          for (const msg of store.messages) {
            if (msg.chatId !== chat.id || msg.senderId === userId) continue;
            if (!msg.readBy.includes(userId)) {
              msg.readBy.push(userId);
              changed = true;
              if (msg.createdAt > maxTs) maxTs = msg.createdAt;
            }
          }
          if (changed) {
            scheduleSave();
            emitToChat(chat, {
              type: 'messages:read',
              chatId: chat.id,
              userId,
              upToTimestamp: maxTs || Date.now(),
            });
            notifyChatSummaryToMembers(chat);
          }
          break;
        }

        case 'chat:delete': {
          const chat = store.chats.find((c) => c.id === evt.chatId);
          if (!chat || !isMemberOfChat(chat, userId)) return;
          const msg = store.messages.find(
            (m) => m.id === evt.messageId && m.chatId === chat.id
          );
          if (!msg || msg.senderId !== userId || msg.deleted) return;
          msg.deleted = true;
          msg.text = '';
          msg.audioId = undefined;
          scheduleSave();
          emitToChat(chat, { type: 'message:deleted', chatId: chat.id, messageId: msg.id });
          notifyChatSummaryToMembers(chat);
          break;
        }

        case 'call:offer': {
          if (
            typeof evt.callId !== 'string' ||
            typeof evt.toUserId !== 'string' ||
            typeof evt.chatId !== 'string' ||
            !evt.sdp
          ) {
            return;
          }
          const callType: CallType = evt.callType === 'video' ? 'video' : 'audio';
          const chat = store.chats.find((c) => c.id === evt.chatId);
          if (!chat || !isMemberOfChat(chat, userId) || !isMemberOfChat(chat, evt.toUserId)) {
            return;
          }
          if (!isUserOnline(evt.toUserId)) {
            emitToUser(userId, {
              type: 'call:unavailable',
              callId: evt.callId,
              toUserId: evt.toUserId,
              reason: 'Собеседник сейчас не в сети',
            });
            createCallLogMessage(chat.id, userId, callType, 'unavailable', 0);
            return;
          }

          // Check if callee already in another active call
          for (const existing of activeCalls.values()) {
            if (existing.calleeId === evt.toUserId || existing.callerId === evt.toUserId) {
              emitToUser(userId, {
                type: 'call:busy',
                callId: evt.callId,
                fromUserId: evt.toUserId,
              });
              return;
            }
          }

          activeCalls.set(evt.callId, {
            callId: evt.callId,
            chatId: chat.id,
            callerId: userId,
            calleeId: evt.toUserId,
            callType,
            startedAt: Date.now(),
          });

          emitToUser(evt.toUserId, {
            type: 'call:offer',
            callId: evt.callId,
            chatId: chat.id,
            callType,
            fromUser: toPublicUser(me),
            sdp: evt.sdp,
          });
          break;
        }

        case 'call:ringing': {
          if (typeof evt.callId !== 'string' || typeof evt.toUserId !== 'string') return;
          emitToUser(evt.toUserId, {
            type: 'call:ringing',
            callId: evt.callId,
            fromUserId: userId,
          });
          break;
        }

        case 'call:answer': {
          if (typeof evt.callId !== 'string' || typeof evt.toUserId !== 'string' || !evt.sdp) {
            return;
          }
          const call = activeCalls.get(evt.callId);
          if (call && call.calleeId === userId) {
            call.answeredAt = Date.now();
          }
          emitToUser(evt.toUserId, {
            type: 'call:answer',
            callId: evt.callId,
            fromUserId: userId,
            sdp: evt.sdp,
          });
          break;
        }

        case 'call:ice': {
          if (
            typeof evt.callId !== 'string' ||
            typeof evt.toUserId !== 'string' ||
            !evt.candidate
          ) {
            return;
          }
          emitToUser(evt.toUserId, {
            type: 'call:ice',
            callId: evt.callId,
            fromUserId: userId,
            candidate: evt.candidate,
          });
          break;
        }

        case 'call:reject': {
          if (typeof evt.callId !== 'string' || typeof evt.toUserId !== 'string') return;
          const call = activeCalls.get(evt.callId);
          if (call) {
            activeCalls.delete(evt.callId);
            createCallLogMessage(call.chatId, call.callerId, call.callType, 'rejected', 0);
          }
          emitToUser(evt.toUserId, {
            type: 'call:reject',
            callId: evt.callId,
            fromUserId: userId,
          });
          break;
        }

        case 'call:busy': {
          if (typeof evt.callId !== 'string' || typeof evt.toUserId !== 'string') return;
          activeCalls.delete(evt.callId);
          emitToUser(evt.toUserId, {
            type: 'call:busy',
            callId: evt.callId,
            fromUserId: userId,
          });
          break;
        }

        case 'call:hangup': {
          if (typeof evt.callId !== 'string' || typeof evt.toUserId !== 'string') return;
          const call = activeCalls.get(evt.callId);
          if (call) {
            activeCalls.delete(evt.callId);
            if (call.answeredAt) {
              const durationSec = Math.max(1, (Date.now() - call.answeredAt) / 1000);
              createCallLogMessage(
                call.chatId,
                call.callerId,
                call.callType,
                'completed',
                durationSec
              );
            } else {
              createCallLogMessage(call.chatId, call.callerId, call.callType, 'missed', 0);
            }
          }
          emitToUser(evt.toUserId, {
            type: 'call:hangup',
            callId: evt.callId,
            fromUserId: userId,
          });
          break;
        }

        default:
          break;
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      const uid = ws.userId;
      if (!uid) return;
      const set = socketsByUser.get(uid);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          socketsByUser.delete(uid);
          const u = getUserById(uid);
          const now = Date.now();
          if (u) {
            u.lastSeen = now;
            scheduleSave();
          }
          emitToAll({ type: 'presence:update', userId: uid, online: false, lastSeen: now });

          // Cleanly hang up any active calls owned by the disconnected user
          for (const [callId, call] of activeCalls.entries()) {
            if (call.callerId === uid || call.calleeId === uid) {
              const peerId = call.callerId === uid ? call.calleeId : call.callerId;
              activeCalls.delete(callId);
              if (call.answeredAt) {
                createCallLogMessage(
                  call.chatId,
                  call.callerId,
                  call.callType,
                  'completed',
                  Math.max(1, (now - call.answeredAt) / 1000)
                );
              } else {
                createCallLogMessage(call.chatId, call.callerId, call.callType, 'missed', 0);
              }
              emitToUser(peerId, { type: 'call:hangup', callId, fromUserId: uid });
            }
          }
        }
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`MAMAD CHAT запущен на http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Не удалось запустить сервер:', err);
  process.exit(1);
});
