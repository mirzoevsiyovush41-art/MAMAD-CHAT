import type { AuthResponse, ChatSummary, MessageItem, UserPublic } from '../shared/types';

// Strictly held in JS memory (never written to localStorage/sessionStorage)
let authToken: string | null = null;
const audioBlobUrlCache = new Map<string, string>();

export function setAuthToken(token: string | null): void {
  authToken = token;
  if (!token) {
    revokeAllAudioUrls();
  }
}

export function getAuthToken(): string | null {
  return authToken;
}

export function revokeAllAudioUrls(): void {
  for (const url of audioBlobUrlCache.values()) {
    URL.revokeObjectURL(url);
  }
  audioBlobUrlCache.clear();
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const res = await fetch(url, { ...init, headers });
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const errMsg =
      payload && typeof payload === 'object' && 'error' in payload && typeof (payload as { error: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : `Ошибка запроса (${res.status})`;
    throw new Error(errMsg);
  }

  return payload as T;
}

export async function registerUser(params: {
  name: string;
  login: string;
  password: string;
}): Promise<AuthResponse> {
  return requestJson<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function loginUser(params: {
  login: string;
  password: string;
}): Promise<AuthResponse> {
  return requestJson<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function logoutUser(): Promise<void> {
  if (!authToken) return;
  try {
    await requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  } catch {
    // Ignore errors on logout cleanup
  } finally {
    setAuthToken(null);
  }
}

export async function updateProfile(params: {
  name?: string;
  bio?: string;
  avatarColor?: string;
}): Promise<{ user: UserPublic }> {
  return requestJson<{ user: UserPublic }>('/api/me', {
    method: 'PATCH',
    body: JSON.stringify(params),
  });
}

export async function searchUsers(query: string): Promise<UserPublic[]> {
  const q = encodeURIComponent(query.trim());
  const data = await requestJson<{ users: UserPublic[] }>(`/api/users?q=${q}`);
  return data.users;
}

export async function fetchChats(): Promise<ChatSummary[]> {
  const data = await requestJson<{ chats: ChatSummary[] }>('/api/chats');
  return data.chats;
}

export async function createOrOpenDirectChat(userId: string): Promise<ChatSummary> {
  const data = await requestJson<{ chat: ChatSummary }>('/api/chats/direct', {
    method: 'POST',
    body: JSON.stringify({ userId }),
  });
  return data.chat;
}

export async function fetchMessages(
  chatId: string,
  opts?: { limit?: number; before?: number }
): Promise<{ messages: MessageItem[]; hasMore: boolean }> {
  const params = new URLSearchParams();
  if (opts?.limit) params.set('limit', String(opts.limit));
  if (opts?.before) params.set('before', String(opts.before));
  const qs = params.toString();
  return requestJson<{ messages: MessageItem[]; hasMore: boolean }>(
    `/api/chats/${encodeURIComponent(chatId)}/messages${qs ? `?${qs}` : ''}`
  );
}

export async function uploadVoiceMessage(params: {
  chatId: string;
  base64: string;
  mimeType: string;
  durationSec: number;
  waveform: number[];
  clientId: string;
  replyToId?: string;
}): Promise<MessageItem> {
  const data = await requestJson<{ message: MessageItem }>(
    `/api/chats/${encodeURIComponent(params.chatId)}/voice`,
    {
      method: 'POST',
      body: JSON.stringify({
        base64: params.base64,
        mimeType: params.mimeType,
        durationSec: params.durationSec,
        waveform: params.waveform,
        clientId: params.clientId,
        replyToId: params.replyToId,
      }),
    }
  );
  return data.message;
}

export async function fetchVoiceBlobUrl(audioId: string): Promise<string> {
  const cached = audioBlobUrlCache.get(audioId);
  if (cached) return cached;
  if (!authToken) {
    throw new Error('Требуется вход в аккаунт');
  }
  const res = await fetch(`/api/audio/${encodeURIComponent(audioId)}`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  if (!res.ok) {
    throw new Error('Не удалось загрузить голосовое сообщение');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  audioBlobUrlCache.set(audioId, url);
  return url;
}
