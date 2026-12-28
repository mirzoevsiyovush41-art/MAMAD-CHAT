import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { CallOverlay } from './components/CallOverlay';
import type { ActiveCallUiState } from './components/CallOverlay';
import { ChatPane } from './components/ChatPane';
import { ChatSidebar } from './components/ChatSidebar';
import { NewChatModal } from './components/NewChatModal';
import { ProfileModal } from './components/ProfileModal';
import type { RecordedVoicePayload } from './components/VoiceRecorder';
import {
  fetchChats,
  fetchMessages,
  logoutUser,
  setAuthToken,
  uploadVoiceMessage,
} from './lib/api';
import { playCallEndSound, playMessageSound, startRingtone, stopRingtone } from './lib/sound';
import type {
  AuthResponse,
  CallType,
  ChatSummary,
  MessageItem,
  UserPublic,
  WsClientEvent,
  WsServerEvent,
} from './shared/types';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const IDLE_CALL: ActiveCallUiState = {
  phase: 'idle',
  callId: '',
  chatId: '',
  callType: 'audio',
  peer: {
    id: '',
    name: '',
    login: '',
    avatarColor: '#0F766E',
    bio: '',
    createdAt: 0,
    lastSeen: 0,
  },
  isMuted: false,
  isCameraOff: false,
  isScreenSharing: false,
  facingMode: 'user',
  remoteHasVideo: false,
  statusText: '',
};

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [me, setMe] = useState<UserPublic | null>(null);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messagesByChat, setMessagesByChat] = useState<Record<string, MessageItem[]>>({});
  const [hasMoreByChat, setHasMoreByChat] = useState<Record<string, boolean>>({});
  const [loadingChatId, setLoadingChatId] = useState<string | null>(null);
  const [typingByChat, setTypingByChat] = useState<Record<string, Record<string, string>>>({});
  const [connectionState, setConnectionState] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // UI preferences (theme & sounds only — never credentials)
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('mamad_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mamad_sound') !== 'off';
    } catch {
      return true;
    }
  });

  // WebRTC call state
  const [callState, setCallState] = useState<ActiveCallUiState>(IDLE_CALL);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

  // Refs for socket & WebRTC callbacks without stale closures
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const activeChatIdRef = useRef<string | null>(null);
  const meRef = useRef<UserPublic | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  const toastTimerRef = useRef<number | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const callStateRef = useRef<ActiveCallUiState>(IDLE_CALL);
  const incomingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);

  useEffect(() => {
    activeChatIdRef.current = activeChatId;
  }, [activeChatId]);

  useEffect(() => {
    meRef.current = me;
  }, [me]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    try {
      localStorage.setItem('mamad_sound', soundEnabled ? 'on' : 'off');
    } catch {
      // ignore
    }
  }, [soundEnabled]);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('mamad_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  // Update browser tab title with unread count
  useEffect(() => {
    const totalUnread = chats.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
    document.title = totalUnread > 0 ? `(${totalUnread}) MAMAD CHAT` : 'MAMAD CHAT';
  }, [chats]);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  const sendWs = useCallback((event: WsClientEvent): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(event));
    return true;
  }, []);

  const cleanupCall = useCallback((playEndTone = false) => {
    stopRingtone();
    if (playEndTone && soundEnabledRef.current) {
      playCallEndSound();
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    incomingOfferRef.current = null;
    pendingCandidatesRef.current = [];
    setLocalStream(null);
    setRemoteStream(null);
    setCallState(IDLE_CALL);
  }, []);

  const createPeerConnection = useCallback(
    (callId: string, peerId: string) => {
      const pc = new RTCPeerConnection(RTC_CONFIG);

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendWs({
            type: 'call:ice',
            callId,
            toUserId: peerId,
            candidate: ev.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (ev) => {
        const [stream] = ev.streams;
        if (stream) {
          setRemoteStream(stream);
          const hasVideo = stream.getVideoTracks().some((t) => t.readyState === 'live');
          if (hasVideo) {
            setCallState((prev) => ({ ...prev, remoteHasVideo: true }));
          }
          ev.track.onunmute = () => {
            if (ev.track.kind === 'video') {
              setCallState((prev) => ({ ...prev, remoteHasVideo: true }));
            }
          };
          ev.track.onmute = () => {
            if (ev.track.kind === 'video') {
              setCallState((prev) => ({ ...prev, remoteHasVideo: false }));
            }
          };
        }
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        if (state === 'connected') {
          stopRingtone();
          setCallState((prev) =>
            prev.callId === callId ? { ...prev, phase: 'active', statusText: '' } : prev
          );
        } else if (state === 'failed') {
          showToast('Соединение звонка прервано');
          cleanupCall(true);
        } else if (state === 'disconnected') {
          setCallState((prev) =>
            prev.callId === callId
              ? { ...prev, statusText: 'Восстановление связи...' }
              : prev
          );
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [cleanupCall, sendWs, showToast]
  );

  const flushPendingCandidates = useCallback(async (pc: RTCPeerConnection) => {
    const queue = pendingCandidatesRef.current;
    pendingCandidatesRef.current = [];
    for (const cand of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore stale candidate
      }
    }
  }, []);

  // Upsert a chat summary in sorted order
  const upsertChat = useCallback((chat: ChatSummary) => {
    setChats((prev) => {
      const idx = prev.findIndex((c) => c.id === chat.id);
      const next = idx >= 0 ? [...prev] : [chat, ...prev];
      if (idx >= 0) next[idx] = chat;
      next.sort((a, b) => {
        const tA = a.lastMessage?.createdAt ?? a.createdAt;
        const tB = b.lastMessage?.createdAt ?? b.createdAt;
        return tB - tA;
      });
      return next;
    });
  }, []);

  // Append message idempotently
  const appendMessage = useCallback((chatId: string, message: MessageItem) => {
    setMessagesByChat((prev) => {
      const existing = prev[chatId] || [];
      if (existing.some((m) => m.id === message.id)) {
        return prev;
      }
      if (message.clientId) {
        const optIdx = existing.findIndex(
          (m) => m.clientId === message.clientId && m.senderId === message.senderId
        );
        if (optIdx >= 0) {
          const copy = [...existing];
          copy[optIdx] = message;
          return { ...prev, [chatId]: copy };
        }
      }
      return { ...prev, [chatId]: [...existing, message] };
    });
  }, []);

  // WebSocket lifecycle
  useEffect(() => {
    if (!token) return;
    let intentionallyClosed = false;

    const connect = () => {
      if (intentionallyClosed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      setConnectionState(reconnectAttemptRef.current === 0 ? 'connecting' : 'reconnecting');

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onmessage = async (ev) => {
        let evt: WsServerEvent;
        try {
          evt = JSON.parse(ev.data) as WsServerEvent;
        } catch {
          return;
        }

        switch (evt.type) {
          case 'auth:ok': {
            reconnectAttemptRef.current = 0;
            setConnectionState('connected');
            setMe(evt.payload.me);
            setChats(evt.payload.chats);
            // Refresh currently open chat messages after reconnect
            const currentChatId = activeChatIdRef.current;
            if (currentChatId) {
              fetchMessages(currentChatId, { limit: 100 })
                .then((res) => {
                  setMessagesByChat((prev) => ({ ...prev, [currentChatId]: res.messages }));
                  setHasMoreByChat((prev) => ({ ...prev, [currentChatId]: res.hasMore }));
                  sendWs({ type: 'chat:read', chatId: currentChatId });
                })
                .catch(() => {});
            } else if (window.innerWidth >= 768 && evt.payload.chats.length > 0) {
              setActiveChatId(evt.payload.chats[0].id);
            }
            break;
          }

          case 'auth:error': {
            intentionallyClosed = true;
            setAuthToken(null);
            setToken(null);
            setMe(null);
            showToast(evt.error);
            break;
          }

          case 'presence:update': {
            setChats((prev) =>
              prev.map((c) => {
                if (c.type === 'direct' && c.peer && c.peer.id === evt.userId) {
                  return {
                    ...c,
                    peer: { ...c.peer, online: evt.online, lastSeen: evt.lastSeen },
                  };
                }
                return c;
              })
            );
            break;
          }

          case 'user:updated': {
            if (meRef.current?.id === evt.user.id) {
              setMe(evt.user);
            }
            setChats((prev) =>
              prev.map((c) => {
                if (c.type === 'direct' && c.peer && c.peer.id === evt.user.id) {
                  return { ...c, title: evt.user.name, peer: evt.user };
                }
                return c;
              })
            );
            break;
          }

          case 'chat:updated': {
            upsertChat(evt.chat);
            break;
          }

          case 'message:new': {
            appendMessage(evt.chatId, evt.message);
            const isFromMe = evt.message.senderId === meRef.current?.id;
            if (!isFromMe && evt.message.kind !== 'call' && soundEnabledRef.current) {
              playMessageSound();
            }
            if (activeChatIdRef.current === evt.chatId && !isFromMe) {
              sendWs({ type: 'chat:read', chatId: evt.chatId });
            }
            break;
          }

          case 'messages:read': {
            setMessagesByChat((prev) => {
              const list = prev[evt.chatId];
              if (!list) return prev;
              return {
                ...prev,
                [evt.chatId]: list.map((m) =>
                  m.createdAt <= evt.upToTimestamp && !m.readBy.includes(evt.userId)
                    ? { ...m, readBy: [...m.readBy, evt.userId] }
                    : m
                ),
              };
            });
            break;
          }

          case 'message:deleted': {
            setMessagesByChat((prev) => {
              const list = prev[evt.chatId];
              if (!list) return prev;
              return {
                ...prev,
                [evt.chatId]: list.map((m) =>
                  m.id === evt.messageId ? { ...m, deleted: true, text: '', audioId: undefined } : m
                ),
              };
            });
            break;
          }

          case 'typing:update': {
            setTypingByChat((prev) => {
              const chatTypers = { ...(prev[evt.chatId] || {}) };
              if (evt.isTyping) {
                chatTypers[evt.userId] = evt.userName;
              } else {
                delete chatTypers[evt.userId];
              }
              return { ...prev, [evt.chatId]: chatTypers };
            });
            break;
          }

          case 'call:offer': {
            if (callStateRef.current.phase !== 'idle') {
              sendWs({ type: 'call:busy', callId: evt.callId, toUserId: evt.fromUser.id });
              return;
            }
            incomingOfferRef.current = evt.sdp;
            pendingCandidatesRef.current = [];
            setCallState({
              phase: 'incoming',
              callId: evt.callId,
              chatId: evt.chatId,
              callType: evt.callType,
              peer: evt.fromUser,
              isMuted: false,
              isCameraOff: false,
              isScreenSharing: false,
              facingMode: 'user',
              remoteHasVideo: evt.callType === 'video',
              statusText: 'Входящий звонок',
            });
            sendWs({ type: 'call:ringing', callId: evt.callId, toUserId: evt.fromUser.id });
            if (soundEnabledRef.current) {
              startRingtone('incoming');
            }
            break;
          }

          case 'call:ringing': {
            if (callStateRef.current.callId === evt.callId) {
              setCallState((prev) => ({ ...prev, statusText: 'Гудки...' }));
            }
            break;
          }

          case 'call:answer': {
            if (callStateRef.current.callId !== evt.callId || !pcRef.current) return;
            stopRingtone();
            try {
              await pcRef.current.setRemoteDescription(new RTCSessionDescription(evt.sdp));
              await flushPendingCandidates(pcRef.current);
              setCallState((prev) => ({ ...prev, phase: 'active', statusText: '' }));
            } catch {
              showToast('Не удалось установить соединение');
              cleanupCall(true);
            }
            break;
          }

          case 'call:ice': {
            if (callStateRef.current.callId !== evt.callId) return;
            const pc = pcRef.current;
            if (pc && pc.remoteDescription) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(evt.candidate));
              } catch {
                // ignore
              }
            } else {
              pendingCandidatesRef.current.push(evt.candidate);
            }
            break;
          }

          case 'call:reject': {
            if (callStateRef.current.callId !== evt.callId) return;
            showToast('Собеседник отклонил звонок');
            cleanupCall(true);
            break;
          }

          case 'call:busy': {
            if (callStateRef.current.callId !== evt.callId) return;
            showToast('Линия занята');
            cleanupCall(true);
            break;
          }

          case 'call:unavailable': {
            if (callStateRef.current.callId !== evt.callId) return;
            showToast(evt.reason || 'Собеседник не в сети');
            cleanupCall(true);
            break;
          }

          case 'call:hangup': {
            if (callStateRef.current.callId !== evt.callId) return;
            showToast('Звонок завершён');
            cleanupCall(true);
            break;
          }

          default:
            break;
        }
      };

      ws.onclose = () => {
        if (intentionallyClosed) return;
        const delay = Math.min(8000, 1000 * Math.pow(1.6, reconnectAttemptRef.current));
        reconnectAttemptRef.current += 1;
        setConnectionState('reconnecting');
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      intentionallyClosed = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [appendMessage, cleanupCall, flushPendingCandidates, sendWs, showToast, token, upsertChat]);

  // Load messages when active chat changes
  useEffect(() => {
    if (!token || !activeChatId) return;
    let cancelled = false;
    setLoadingChatId(activeChatId);
    fetchMessages(activeChatId, { limit: 100 })
      .then((res) => {
        if (cancelled) return;
        setMessagesByChat((prev) => ({ ...prev, [activeChatId]: res.messages }));
        setHasMoreByChat((prev) => ({ ...prev, [activeChatId]: res.hasMore }));
        sendWs({ type: 'chat:read', chatId: activeChatId });
      })
      .catch((err) => {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : 'Ошибка загрузки сообщений');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingChatId(null);
      });

    return () => {
      cancelled = true;
    };
  }, [activeChatId, sendWs, showToast, token]);

  const handleAuthSuccess = (auth: AuthResponse) => {
    setAuthToken(auth.token);
    setMe(auth.user);
    setToken(auth.token);
  };

  const handleLogout = async () => {
    cleanupCall(false);
    setProfileOpen(false);
    setNewChatOpen(false);
    await logoutUser();
    setToken(null);
    setMe(null);
    setChats([]);
    setMessagesByChat({});
    setHasMoreByChat({});
    setActiveChatId(null);
    setTypingByChat({});
  };

  const handleSelectChat = (chatId: string) => {
    setActiveChatId(chatId);
    setChats((prev) =>
      prev.map((c) => (c.id === chatId ? { ...c, unreadCount: 0 } : c))
    );
    sendWs({ type: 'chat:read', chatId });
  };

  const handleChatCreated = async (chat: ChatSummary) => {
    upsertChat(chat);
    handleSelectChat(chat.id);
    // Sync full list quietly
    fetchChats()
      .then(setChats)
      .catch(() => {});
  };

  const handleLoadMore = async () => {
    if (!activeChatId) return;
    const current = messagesByChat[activeChatId] || [];
    if (current.length === 0) return;
    try {
      const res = await fetchMessages(activeChatId, {
        limit: 100,
        before: current[0].createdAt,
      });
      setMessagesByChat((prev) => {
        const existing = prev[activeChatId] || [];
        const existingIds = new Set(existing.map((m) => m.id));
        const older = res.messages.filter((m) => !existingIds.has(m.id));
        return { ...prev, [activeChatId]: [...older, ...existing] };
      });
      setHasMoreByChat((prev) => ({ ...prev, [activeChatId]: res.hasMore }));
    } catch {
      showToast('Не удалось загрузить историю');
    }
  };

  const handleSendText = (text: string, replyToId?: string) => {
    if (!activeChatId || !me) return;
    const clientId = makeId();
    const sent = sendWs({
      type: 'chat:send',
      chatId: activeChatId,
      text,
      clientId,
      replyToId,
    });
    if (!sent) {
      showToast('Нет подключения к серверу. Попробуйте через секунду.');
    }
  };

  const handleSendVoice = async (payload: RecordedVoicePayload, replyToId?: string) => {
    if (!activeChatId) return;
    const clientId = makeId();
    const message = await uploadVoiceMessage({
      chatId: activeChatId,
      base64: payload.base64,
      mimeType: payload.mimeType,
      durationSec: payload.durationSec,
      waveform: payload.waveform,
      clientId,
      replyToId,
    });
    appendMessage(activeChatId, message);
  };

  const handleTyping = (isTyping: boolean) => {
    if (!activeChatId) return;
    sendWs({ type: 'chat:typing', chatId: activeChatId, isTyping });
  };

  const handleDeleteMessage = (messageId: string) => {
    if (!activeChatId) return;
    sendWs({ type: 'chat:delete', chatId: activeChatId, messageId });
  };

  // Start outgoing WebRTC call
  const handleStartCall = async (callType: CallType) => {
    const activeChat = chats.find((c) => c.id === activeChatId);
    if (!activeChat || activeChat.type !== 'direct' || !activeChat.peer) return;
    if (callStateRef.current.phase !== 'idle') return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast('Ваш браузер не поддерживает звонки');
      return;
    }

    const peer = activeChat.peer;
    const callId = makeId();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: callType === 'video' ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false,
      });
    } catch (err) {
      showToast(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Разрешите доступ к микрофону и камере в браузере'
          : 'Не удалось включить микрофон или камеру'
      );
      return;
    }

    localStreamRef.current = stream;
    setLocalStream(stream);
    pendingCandidatesRef.current = [];

    setCallState({
      phase: 'outgoing',
      callId,
      chatId: activeChat.id,
      callType,
      peer,
      isMuted: false,
      isCameraOff: false,
      isScreenSharing: false,
      facingMode: 'user',
      remoteHasVideo: callType === 'video',
      statusText: 'Вызов...',
    });

    const pc = createPeerConnection(callId, peer.id);
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const sent = sendWs({
        type: 'call:offer',
        callId,
        chatId: activeChat.id,
        toUserId: peer.id,
        callType,
        sdp: offer,
      });
      if (!sent) {
        showToast('Нет соединения с сервером');
        cleanupCall(false);
        return;
      }
      if (soundEnabledRef.current) {
        startRingtone('outgoing');
      }
    } catch {
      showToast('Ошибка начала звонка');
      cleanupCall(false);
    }
  };

  // Accept incoming WebRTC call
  const handleAcceptCall = async () => {
    const curr = callStateRef.current;
    const offer = incomingOfferRef.current;
    if (curr.phase !== 'incoming' || !offer) return;
    stopRingtone();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: curr.callType === 'video' ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false,
      });
    } catch (err) {
      showToast(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Разрешите доступ к микрофону и камере'
          : 'Не удалось включить микрофон или камеру'
      );
      sendWs({
        type: 'call:reject',
        callId: curr.callId,
        toUserId: curr.peer.id,
        chatId: curr.chatId,
        callType: curr.callType,
      });
      cleanupCall(false);
      return;
    }

    localStreamRef.current = stream;
    setLocalStream(stream);
    setCallState((prev) => ({ ...prev, phase: 'connecting', statusText: 'Подключение...' }));

    const pc = createPeerConnection(curr.callId, curr.peer.id);
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    try {
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      await flushPendingCandidates(pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sendWs({
        type: 'call:answer',
        callId: curr.callId,
        toUserId: curr.peer.id,
        sdp: answer,
      });
      setCallState((prev) => ({ ...prev, phase: 'active', statusText: '' }));
    } catch {
      showToast('Не удалось ответить на звонок');
      cleanupCall(true);
    }
  };

  const handleRejectCall = () => {
    const curr = callStateRef.current;
    if (curr.phase !== 'incoming') return;
    sendWs({
      type: 'call:reject',
      callId: curr.callId,
      toUserId: curr.peer.id,
      chatId: curr.chatId,
      callType: curr.callType,
    });
    cleanupCall(false);
  };

  const handleHangupCall = () => {
    const curr = callStateRef.current;
    if (curr.phase === 'idle') return;
    sendWs({ type: 'call:hangup', callId: curr.callId, toUserId: curr.peer.id });
    cleanupCall(true);
  };

  const handleToggleMute = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !callStateRef.current.isMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setCallState((prev) => ({ ...prev, isMuted: nextMuted }));
  };

  const handleToggleCamera = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextOff = !callStateRef.current.isCameraOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    setCallState((prev) => ({ ...prev, isCameraOff: nextOff }));
  };

  const handleSwitchCamera = async () => {
    const curr = callStateRef.current;
    const pc = pcRef.current;
    const stream = localStreamRef.current;
    if (!pc || !stream || curr.callType !== 'video') return;

    const nextFacing = curr.facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { exact: nextFacing } },
        audio: false,
      });
      const newVideoTrack = nextStream.getVideoTracks()[0];
      const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
      if (sender && newVideoTrack) {
        await sender.replaceTrack(newVideoTrack);
      }
      stream.getVideoTracks().forEach((t) => {
        t.stop();
        stream.removeTrack(t);
      });
      stream.addTrack(newVideoTrack);
      setLocalStream(new MediaStream(stream.getTracks()));
      setCallState((prev) => ({ ...prev, facingMode: nextFacing, isCameraOff: false }));
    } catch {
      showToast('Вторая камера недоступна');
    }
  };

  const handleToggleScreenShare = async () => {
    const curr = callStateRef.current;
    const pc = pcRef.current;
    const stream = localStreamRef.current;
    if (!pc || !stream || curr.callType !== 'video') return;

    const restoreCamera = async () => {
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: curr.facingMode },
          audio: false,
        });
        const camTrack = camStream.getVideoTracks()[0];
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
        if (sender && camTrack) {
          await sender.replaceTrack(camTrack);
        }
        stream.getVideoTracks().forEach((t) => stream.removeTrack(t));
        stream.addTrack(camTrack);
        setLocalStream(new MediaStream(stream.getTracks()));
      } catch {
        // ignore
      }
      setCallState((prev) => ({ ...prev, isScreenSharing: false, isCameraOff: false }));
    };

    if (curr.isScreenSharing) {
      await restoreCamera();
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = displayStream.getVideoTracks()[0];
      screenStreamRef.current = displayStream;
      const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
      if (sender && screenTrack) {
        await sender.replaceTrack(screenTrack);
      }
      screenTrack.onended = () => {
        void restoreCamera();
      };
      const audioTracks = stream.getAudioTracks();
      setLocalStream(new MediaStream([...audioTracks, screenTrack]));
      setCallState((prev) => ({ ...prev, isScreenSharing: true, isCameraOff: false }));
    } catch {
      // User cancelled screen picker
    }
  };

  if (!token || !me) {
    return (
      <AuthScreen
        onSuccess={handleAuthSuccess}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
      />
    );
  }

  const activeChat = chats.find((c) => c.id === activeChatId) || null;
  const activeMessages = activeChatId ? messagesByChat[activeChatId] || [] : [];
  const typingNamesMap: Record<string, string[]> = {};
  for (const [cid, users] of Object.entries(typingByChat)) {
    typingNamesMap[cid] = Object.values(users);
  }

  return (
    <div className="h-full w-full flex overflow-hidden bg-[#F5F7F9] dark:bg-[#0B1117]">
      {/* Left Sidebar (full-width on mobile when no chat selected) */}
      <div
        className={`${
          activeChatId ? 'hidden md:flex' : 'flex'
        } w-full md:w-[320px] lg:w-[350px] shrink-0 h-full`}
      >
        <ChatSidebar
          me={me}
          chats={chats}
          activeChatId={activeChatId}
          typingByChat={typingNamesMap}
          isDark={isDark}
          onSelectChat={handleSelectChat}
          onOpenNewChat={() => setNewChatOpen(true)}
          onOpenProfile={() => setProfileOpen(true)}
          onToggleTheme={() => setIsDark((d) => !d)}
        />
      </div>

      {/* Main Chat Pane */}
      <div className={`${activeChatId ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 h-full`}>
        <ChatPane
          me={me}
          chat={activeChat}
          messages={activeMessages}
          loadingMessages={loadingChatId === activeChatId}
          hasMoreMessages={Boolean(activeChatId && hasMoreByChat[activeChatId])}
          typingNames={activeChatId ? typingNamesMap[activeChatId] || [] : []}
          connectionState={connectionState}
          onBackMobile={() => setActiveChatId(null)}
          onLoadMore={handleLoadMore}
          onSendText={handleSendText}
          onSendVoice={handleSendVoice}
          onTyping={handleTyping}
          onDeleteMessage={handleDeleteMessage}
          onStartCall={handleStartCall}
          onOpenNewChat={() => setNewChatOpen(true)}
          onToastError={showToast}
        />
      </div>

      {/* Modals */}
      <NewChatModal
        open={newChatOpen}
        onClose={() => setNewChatOpen(false)}
        onChatSelected={handleChatCreated}
      />

      <ProfileModal
        open={profileOpen}
        user={me}
        isDark={isDark}
        soundEnabled={soundEnabled}
        onToggleTheme={() => setIsDark((d) => !d)}
        onToggleSound={() => setSoundEnabled((s) => !s)}
        onUserUpdated={setMe}
        onLogout={handleLogout}
        onClose={() => setProfileOpen(false)}
      />

      {/* WebRTC Call Overlay */}
      <CallOverlay
        call={callState}
        localStream={localStream}
        remoteStream={remoteStream}
        onAccept={handleAcceptCall}
        onReject={handleRejectCall}
        onHangup={handleHangupCall}
        onToggleMute={handleToggleMute}
        onToggleCamera={handleToggleCamera}
        onSwitchCamera={handleSwitchCamera}
        onToggleScreenShare={handleToggleScreenShare}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[80] max-w-[90vw] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium shadow-lg pointer-events-none text-center"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
