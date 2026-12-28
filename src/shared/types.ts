export type CallType = 'audio' | 'video';

export type CallStatus = 'completed' | 'missed' | 'rejected' | 'unavailable';

export type MessageKind = 'text' | 'voice' | 'call';

export interface UserPublic {
  id: string;
  name: string;
  login: string;
  avatarColor: string;
  bio: string;
  createdAt: number;
  lastSeen: number;
  online?: boolean;
}

export interface ReplyPreview {
  id: string;
  senderName: string;
  kind: MessageKind;
  text: string;
}

export interface MessageItem {
  id: string;
  clientId?: string;
  chatId: string;
  senderId: string;
  senderName?: string;
  senderColor?: string;
  kind: MessageKind;
  text: string;
  replyToId?: string;
  replyPreview?: ReplyPreview;
  audioId?: string;
  audioMime?: string;
  durationSec?: number;
  waveform?: number[];
  callType?: CallType;
  callStatus?: CallStatus;
  callDurationSec?: number;
  createdAt: number;
  readBy: string[];
  deleted?: boolean;
}

export interface ChatSummary {
  id: string;
  type: 'general' | 'direct';
  title: string;
  memberIds: string[];
  peer?: UserPublic;
  lastMessage?: MessageItem;
  unreadCount: number;
  memberCount: number;
  createdAt: number;
}

export interface AuthResponse {
  token: string;
  user: UserPublic;
}

export interface InitPayload {
  me: UserPublic;
  chats: ChatSummary[];
  onlineUserIds: string[];
}

export type WsServerEvent =
  | { type: 'auth:ok'; payload: InitPayload }
  | { type: 'auth:error'; error: string }
  | { type: 'presence:update'; userId: string; online: boolean; lastSeen: number }
  | { type: 'user:updated'; user: UserPublic }
  | { type: 'chat:updated'; chat: ChatSummary }
  | { type: 'message:new'; message: MessageItem; chatId: string }
  | { type: 'messages:read'; chatId: string; userId: string; upToTimestamp: number }
  | { type: 'message:deleted'; chatId: string; messageId: string }
  | { type: 'typing:update'; chatId: string; userId: string; userName: string; isTyping: boolean }
  | {
      type: 'call:offer';
      callId: string;
      chatId: string;
      callType: CallType;
      fromUser: UserPublic;
      sdp: RTCSessionDescriptionInit;
    }
  | { type: 'call:ringing'; callId: string; fromUserId: string }
  | {
      type: 'call:answer';
      callId: string;
      fromUserId: string;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'call:ice';
      callId: string;
      fromUserId: string;
      candidate: RTCIceCandidateInit;
    }
  | { type: 'call:reject'; callId: string; fromUserId: string }
  | { type: 'call:busy'; callId: string; fromUserId: string }
  | { type: 'call:unavailable'; callId: string; toUserId: string; reason: string }
  | { type: 'call:hangup'; callId: string; fromUserId: string }
  | { type: 'error'; message: string };

export type WsClientEvent =
  | { type: 'auth'; token: string }
  | {
      type: 'chat:send';
      chatId: string;
      text: string;
      clientId: string;
      replyToId?: string;
    }
  | { type: 'chat:typing'; chatId: string; isTyping: boolean }
  | { type: 'chat:read'; chatId: string }
  | { type: 'chat:delete'; chatId: string; messageId: string }
  | {
      type: 'call:offer';
      callId: string;
      chatId: string;
      toUserId: string;
      callType: CallType;
      sdp: RTCSessionDescriptionInit;
    }
  | { type: 'call:ringing'; callId: string; toUserId: string }
  | {
      type: 'call:answer';
      callId: string;
      toUserId: string;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'call:ice';
      callId: string;
      toUserId: string;
      candidate: RTCIceCandidateInit;
    }
  | { type: 'call:reject'; callId: string; toUserId: string; chatId: string; callType: CallType }
  | { type: 'call:busy'; callId: string; toUserId: string }
  | { type: 'call:hangup'; callId: string; toUserId: string };
