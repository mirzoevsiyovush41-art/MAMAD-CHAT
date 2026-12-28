import { Fragment, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Loader2,
  MessageSquarePlus,
  Mic,
  Phone,
  PhoneMissed,
  Reply,
  Send,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  formatDateDivider,
  formatDuration,
  formatLastSeen,
  formatTime,
  isSameDay,
  pluralizeMembers,
} from '../lib/format';
import type { CallType, ChatSummary, MessageItem, UserPublic } from '../shared/types';
import { Avatar } from './Avatar';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';
import { VoiceRecorder } from './VoiceRecorder';
import type { RecordedVoicePayload } from './VoiceRecorder';

interface ChatPaneProps {
  me: UserPublic;
  chat: ChatSummary | null;
  messages: MessageItem[];
  loadingMessages: boolean;
  hasMoreMessages: boolean;
  typingNames: string[];
  connectionState: 'connecting' | 'connected' | 'reconnecting';
  onBackMobile: () => void;
  onLoadMore: () => void;
  onSendText: (text: string, replyToId?: string) => void;
  onSendVoice: (payload: RecordedVoicePayload, replyToId?: string) => Promise<void>;
  onTyping: (isTyping: boolean) => void;
  onDeleteMessage: (messageId: string) => void;
  onStartCall: (callType: CallType) => void;
  onOpenNewChat: () => void;
  onToastError: (msg: string) => void;
}

export function ChatPane({
  me,
  chat,
  messages,
  loadingMessages,
  hasMoreMessages,
  typingNames,
  connectionState,
  onBackMobile,
  onLoadMore,
  onSendText,
  onSendVoice,
  onTyping,
  onDeleteMessage,
  onStartCall,
  onOpenNewChat,
  onToastError,
}: ChatPaneProps) {
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<MessageItem | null>(null);
  const [recording, setRecording] = useState(false);
  const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const isTypingRef = useRef(false);
  const prevChatIdRef = useRef<string | null>(null);

  useEffect(() => {
    setReplyTo(null);
    setRecording(false);
    setActiveActionMsgId(null);
    setDraft('');
  }, [chat?.id]);

  // Auto-scroll to bottom on chat switch or new message
  useEffect(() => {
    if (!chat) return;
    const isChatChange = prevChatIdRef.current !== chat.id;
    prevChatIdRef.current = chat.id;
    if (isChatChange) {
      endRef.current?.scrollIntoView({ behavior: 'auto' });
    } else {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, chat?.id]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [draft]);

  const stopTypingSignal = () => {
    if (typingTimerRef.current !== null) {
      window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    if (isTypingRef.current) {
      isTypingRef.current = false;
      onTyping(false);
    }
  };

  useEffect(() => {
    return () => stopTypingSignal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat?.id]);

  if (!chat) {
    return (
      <div className="hidden md:flex flex-1 flex-col items-center justify-center bg-[#F5F7F9] dark:bg-[#0B1117] px-8 text-center">
        <div className="w-16 h-16 rounded-2xl bg-white dark:bg-[#111820] border border-slate-200 dark:border-slate-800 flex items-center justify-center text-teal-700 dark:text-teal-400 shadow-xs mb-5">
          <MessageSquarePlus className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
          Выберите чат
        </h2>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed">
          Начните личную переписку, запишите голосовое сообщение или позвоните собеседнику прямо из браузера.
        </p>
        <button
          type="button"
          onClick={onOpenNewChat}
          className="mt-6 h-11 px-5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold transition-colors"
        >
          Начать новый чат
        </button>
      </div>
    );
  }

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!val.trim()) {
      stopTypingSignal();
      return;
    }
    if (!isTypingRef.current) {
      isTypingRef.current = true;
      onTyping(true);
    }
    if (typingTimerRef.current !== null) {
      window.clearTimeout(typingTimerRef.current);
    }
    typingTimerRef.current = window.setTimeout(() => {
      isTypingRef.current = false;
      onTyping(false);
    }, 2400);
  };

  const handleSend = () => {
    const clean = draft.trim();
    if (!clean) return;
    stopTypingSignal();
    onSendText(clean, replyTo?.id);
    setDraft('');
    setReplyTo(null);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
      if (!isCoarsePointer) {
        e.preventDefault();
        handleSend();
      }
    }
  };

  const handleVoiceComplete = async (payload: RecordedVoicePayload) => {
    await onSendVoice(payload, replyTo?.id);
    setReplyTo(null);
    setRecording(false);
  };

  const statusLine = (() => {
    if (connectionState === 'reconnecting') return 'Переподключение...';
    if (typingNames.length > 0) {
      return chat.type === 'general' ? `${typingNames[0]} печатает...` : 'печатает...';
    }
    if (chat.type === 'general') {
      return pluralizeMembers(chat.memberCount);
    }
    if (chat.peer) {
      return formatLastSeen(chat.peer.lastSeen, chat.peer.online);
    }
    return '';
  })();

  const isDirect = chat.type === 'direct' && Boolean(chat.peer);

  return (
    <section className="flex-1 flex flex-col h-full min-w-0 bg-[#EEF2F5] dark:bg-[#0B1117]">
      {/* Chat Header */}
      <header className="shrink-0 h-16 px-2.5 sm:px-5 bg-white dark:bg-[#111820] border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2 pt-safe z-10">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            className="md:hidden min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            aria-label="Назад к чатам"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <Avatar
            name={chat.title}
            color={chat.peer?.avatarColor}
            online={chat.peer?.online}
            isGroup={chat.type === 'general'}
            size="sm"
          />

          <div className="min-w-0">
            <h2 className="text-[15px] sm:text-base font-semibold text-slate-900 dark:text-white truncate leading-tight">
              {chat.title}
            </h2>
            <p
              className={`text-xs truncate mt-0.5 ${
                typingNames.length > 0 || (isDirect && chat.peer?.online)
                  ? 'text-teal-700 dark:text-teal-400 font-medium'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {statusLine}
            </p>
          </div>
        </div>

        {isDirect && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onStartCall('audio')}
              className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors"
              title="Аудиозвонок"
              aria-label="Аудиозвонок"
            >
              <Phone className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => onStartCall('video')}
              className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors"
              title="Видеозвонок"
              aria-label="Видеозвонок"
            >
              <Video className="w-5 h-5" />
            </button>
          </div>
        )}
      </header>

      {/* Messages Timeline */}
      <div
        className="flex-1 overflow-y-auto chat-scroll px-3 sm:px-6 py-4"
        onClick={() => setActiveActionMsgId(null)}
      >
        <div className="max-w-3xl mx-auto flex flex-col gap-1.5">
          {hasMoreMessages && (
            <div className="text-center mb-3">
              <button
                type="button"
                onClick={onLoadMore}
                className="px-4 py-1.5 rounded-full text-xs font-medium bg-white dark:bg-[#161F2A] border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Загрузить ранние сообщения
              </button>
            </div>
          )}

          {loadingMessages && messages.length === 0 ? (
            <div className="py-16 flex items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span className="text-sm">Загрузка переписки...</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="py-16 text-center px-6">
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                Здесь пока нет сообщений
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Напишите приветственное сообщение или отправьте голосовую заметку.
              </p>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const prev = idx > 0 ? messages[idx - 1] : null;
              const showDateDivider = !prev || !isSameDay(prev.createdAt, msg.createdAt);
              const isOwn = msg.senderId === me.id;
              const showSenderName =
                chat.type === 'general' &&
                !isOwn &&
                msg.kind !== 'call' &&
                (!prev || prev.senderId !== msg.senderId || showDateDivider || prev.kind === 'call');
              const isReadByOther = msg.readBy.some((id) => id !== me.id);
              const showActions = activeActionMsgId === msg.id;

              return (
                <Fragment key={msg.id}>
                  {showDateDivider && (
                    <div className="flex justify-center my-3">
                      <span className="px-3 py-1 rounded-full text-xs font-medium bg-white/85 dark:bg-[#161F2A]/90 text-slate-500 dark:text-slate-400 border border-slate-200/70 dark:border-slate-800">
                        {formatDateDivider(msg.createdAt)}
                      </span>
                    </div>
                  )}

                  {msg.kind === 'call' ? (
                    <div className="flex justify-center my-1.5 animate-msg-in">
                      <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/90 dark:bg-[#161F2A] border border-slate-200/70 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                        {msg.callStatus === 'missed' || msg.callStatus === 'unavailable' ? (
                          <PhoneMissed className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        ) : msg.callType === 'video' ? (
                          <Video className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                        ) : (
                          <Phone className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                        )}
                        <span className="font-medium">
                          {msg.callType === 'video' ? 'Видеозвонок' : 'Аудиозвонок'}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span>
                          {msg.callStatus === 'completed'
                            ? formatDuration(msg.callDurationSec || 0)
                            : msg.callStatus === 'rejected'
                              ? 'отклонён'
                              : msg.callStatus === 'unavailable'
                                ? 'не в сети'
                                : 'пропущен'}
                        </span>
                        <span className="text-slate-400 font-mono tabular-nums">
                          {formatTime(msg.createdAt)}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div
                      className={`group flex flex-col animate-msg-in ${
                        isOwn ? 'items-end' : 'items-start'
                      } ${prev && prev.senderId === msg.senderId && !showDateDivider ? 'mt-0.5' : 'mt-2'}`}
                    >
                      <div
                        className={`flex items-end gap-1.5 max-w-[86%] sm:max-w-[74%] ${
                          isOwn ? 'flex-row-reverse' : 'flex-row'
                        }`}
                      >
                        <div
                          onClick={(e) => {
                            if (msg.deleted) return;
                            e.stopPropagation();
                            setActiveActionMsgId((curr) => (curr === msg.id ? null : msg.id));
                          }}
                          className={`relative rounded-2xl px-3.5 py-2.5 text-[15px] leading-relaxed shadow-[0_1px_2px_rgba(15,23,42,0.05)] ${
                            isOwn
                              ? 'bg-teal-700 dark:bg-teal-600 text-white rounded-br-md'
                              : 'bg-white dark:bg-[#161F2A] text-slate-900 dark:text-slate-100 rounded-bl-md border border-slate-200/60 dark:border-slate-800/80'
                          }`}
                        >
                          {showSenderName && (
                            <p
                              className="text-xs font-semibold mb-1"
                              style={{ color: msg.senderColor || '#0F766E' }}
                            >
                              {msg.senderName}
                            </p>
                          )}

                          {msg.replyPreview && !msg.deleted && (
                            <div
                              className={`mb-2 px-2.5 py-1.5 rounded-lg text-xs ${
                                isOwn
                                  ? 'bg-white/12 text-teal-50'
                                  : 'bg-slate-100 dark:bg-[#0E151D] text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              <p className="font-semibold truncate">{msg.replyPreview.senderName}</p>
                              <p className="truncate opacity-85">{msg.replyPreview.text}</p>
                            </div>
                          )}

                          {msg.deleted ? (
                            <p
                              className={`text-sm italic ${
                                isOwn ? 'text-teal-100/80' : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              Сообщение удалено
                            </p>
                          ) : msg.kind === 'voice' && msg.audioId ? (
                            <VoiceMessagePlayer
                              audioId={msg.audioId}
                              durationSec={msg.durationSec || 1}
                              waveform={msg.waveform}
                              isOwn={isOwn}
                            />
                          ) : (
                            <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                          )}

                          <div
                            className={`mt-1 flex items-center justify-end gap-1 text-[11px] font-mono tabular-nums ${
                              isOwn
                                ? 'text-teal-100/80'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            <span>{formatTime(msg.createdAt)}</span>
                            {isOwn && !msg.deleted && (
                              isReadByOther ? (
                                <CheckCheck className="w-3.5 h-3.5 text-teal-100" />
                              ) : (
                                <Check className="w-3.5 h-3.5 text-teal-100/80" />
                              )
                            )}
                          </div>
                        </div>

                        {/* Contextual actions (hover on desktop, tap on mobile) */}
                        {!msg.deleted && (
                          <div
                            className={`flex items-center gap-0.5 transition-opacity ${
                              showActions
                                ? 'opacity-100'
                                : 'opacity-0 pointer-events-none sm:group-hover:opacity-100 sm:group-hover:pointer-events-auto'
                            }`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setReplyTo(msg);
                                setActiveActionMsgId(null);
                                textareaRef.current?.focus();
                              }}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-white/80 dark:hover:bg-slate-800 transition-colors"
                              title="Ответить"
                              aria-label="Ответить"
                            >
                              <Reply className="w-4 h-4" />
                            </button>
                            {isOwn && (
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveActionMsgId(null);
                                  onDeleteMessage(msg.id);
                                }}
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-white/80 dark:hover:bg-slate-800 transition-colors"
                                title="Удалить"
                                aria-label="Удалить"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </Fragment>
              );
            })
          )}
          <div ref={endRef} />
        </div>
      </div>

      {/* Composer */}
      <div className="shrink-0 bg-white dark:bg-[#111820] border-t border-slate-200/80 dark:border-slate-800/80 px-2.5 sm:px-5 py-2.5 pb-safe">
        <div className="max-w-3xl mx-auto">
          {replyTo && (
            <div className="mb-2 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#0B1117] text-xs">
              <div className="min-w-0 flex-1">
                <span className="font-semibold text-teal-700 dark:text-teal-400">
                  Ответ: {replyTo.senderId === me.id ? 'Вы' : replyTo.senderName || 'Пользователь'}
                </span>
                <p className="truncate text-slate-600 dark:text-slate-300 mt-0.5">
                  {replyTo.kind === 'voice' ? 'Голосовое сообщение' : replyTo.text}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Отменить ответ"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {recording ? (
            <VoiceRecorder
              onSend={handleVoiceComplete}
              onCancel={() => setRecording(false)}
              onError={(msg) => onToastError(msg)}
            />
          ) : (
            <div className="flex items-end gap-2">
              <textarea
                ref={textareaRef}
                rows={1}
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Написать сообщение..."
                maxLength={4000}
                className="flex-1 min-h-[44px] max-h-[132px] px-4 py-2.5 rounded-2xl bg-slate-100 dark:bg-[#0B1117] text-[15px] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-none focus:outline-none focus:ring-2 focus:ring-teal-600/25 leading-snug"
              />

              {draft.trim() ? (
                <button
                  type="button"
                  onClick={handleSend}
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white flex items-center justify-center transition-colors shrink-0 active:scale-95"
                  aria-label="Отправить сообщение"
                  title="Отправить"
                >
                  <Send className="w-[18px] h-[18px]" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setRecording(true)}
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-teal-50 dark:bg-slate-800 dark:hover:bg-teal-950/50 text-teal-700 dark:text-teal-400 flex items-center justify-center transition-colors shrink-0 active:scale-95"
                  aria-label="Записать голосовое сообщение"
                  title="Голосовое сообщение"
                >
                  <Mic className="w-5 h-5" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
