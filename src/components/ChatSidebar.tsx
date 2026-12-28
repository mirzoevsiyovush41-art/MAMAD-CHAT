import { useMemo, useState } from 'react';
import {
  MessageCircle,
  Mic,
  Moon,
  Phone,
  Search,
  SquarePen,
  Sun,
  Video,
} from 'lucide-react';
import { formatChatListTime, formatDuration } from '../lib/format';
import type { ChatSummary, UserPublic } from '../shared/types';
import { Avatar } from './Avatar';

interface ChatSidebarProps {
  me: UserPublic;
  chats: ChatSummary[];
  activeChatId: string | null;
  typingByChat: Record<string, string[]>;
  isDark: boolean;
  onSelectChat: (chatId: string) => void;
  onOpenNewChat: () => void;
  onOpenProfile: () => void;
  onToggleTheme: () => void;
}

export function ChatSidebar({
  me,
  chats,
  activeChatId,
  typingByChat,
  isDark,
  onSelectChat,
  onOpenNewChat,
  onOpenProfile,
  onToggleTheme,
}: ChatSidebarProps) {
  const [search, setSearch] = useState('');

  const filteredChats = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter((c) => {
      const titleMatch = c.title.toLowerCase().includes(q);
      const loginMatch = c.peer?.login.toLowerCase().includes(q) ?? false;
      const msgMatch = c.lastMessage?.text.toLowerCase().includes(q) ?? false;
      return titleMatch || loginMatch || msgMatch;
    });
  }, [chats, search]);

  const renderPreview = (chat: ChatSummary) => {
    const typers = typingByChat[chat.id] || [];
    if (typers.length > 0) {
      return (
        <span className="text-teal-700 dark:text-teal-400 font-medium truncate">
          {chat.type === 'general' ? `${typers[0]} печатает...` : 'печатает...'}
        </span>
      );
    }

    const msg = chat.lastMessage;
    if (!msg) {
      return (
        <span className="text-slate-400 dark:text-slate-500 truncate">
          {chat.type === 'general' ? 'Общий канал для всех участников' : 'Начните переписку'}
        </span>
      );
    }

    const prefix =
      msg.senderId === me.id
        ? 'Вы: '
        : chat.type === 'general' && msg.senderName
          ? `${msg.senderName.split(' ')[0]}: `
          : '';

    if (msg.deleted) {
      return (
        <span className="text-slate-400 dark:text-slate-500 italic truncate">
          {prefix}Сообщение удалено
        </span>
      );
    }

    if (msg.kind === 'voice') {
      return (
        <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 truncate">
          {prefix && <span className="text-slate-600 dark:text-slate-300">{prefix}</span>}
          <Mic className="w-3.5 h-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
          <span className="truncate">
            Голосовое · {formatDuration(msg.durationSec || 0)}
          </span>
        </span>
      );
    }

    if (msg.kind === 'call') {
      const Icon = msg.callType === 'video' ? Video : Phone;
      const statusText =
        msg.callStatus === 'completed'
          ? formatDuration(msg.callDurationSec || 0)
          : msg.callStatus === 'rejected'
            ? 'отклонён'
            : msg.callStatus === 'unavailable'
              ? 'не в сети'
              : 'пропущен';
      return (
        <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 truncate">
          <Icon className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            {msg.callType === 'video' ? 'Видеозвонок' : 'Аудиозвонок'} · {statusText}
          </span>
        </span>
      );
    }

    return (
      <span className="text-slate-500 dark:text-slate-400 truncate">
        {prefix && (
          <span className="text-slate-700 dark:text-slate-300 font-medium">{prefix}</span>
        )}
        {msg.text}
      </span>
    );
  };

  return (
    <aside className="w-full h-full flex flex-col bg-white dark:bg-[#111820] border-r border-slate-200/80 dark:border-slate-800/80 select-none">
      {/* Header */}
      <header className="shrink-0 h-16 px-4 flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/80 pt-safe">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-teal-700 dark:bg-teal-600 text-white flex items-center justify-center shrink-0">
            <MessageCircle className="w-4 h-4" />
          </div>
          <span className="text-[17px] font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap truncate">
            MAMAD CHAT
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title={isDark ? 'Светлая тема' : 'Тёмная тема'}
            aria-label="Сменить тему"
          >
            {isDark ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
          </button>
          <button
            type="button"
            onClick={onOpenNewChat}
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors"
            title="Новый чат"
            aria-label="Новый чат"
          >
            <SquarePen className="w-[19px] h-[19px]" />
          </button>
        </div>
      </header>

      {/* Search */}
      <div className="shrink-0 px-3.5 py-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск чатов..."
            className="w-full h-10 pl-10 pr-3 rounded-xl bg-slate-100 dark:bg-[#0B1117] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/25"
          />
        </div>
      </div>

      {/* Chat List */}
      <div className="flex-1 overflow-y-auto chat-scroll px-2 pb-2">
        {filteredChats.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
              Чаты не найдены
            </p>
            <button
              type="button"
              onClick={onOpenNewChat}
              className="mt-3 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 text-white text-sm font-medium transition-colors"
            >
              Найти собеседника
            </button>
          </div>
        ) : (
          <div className="space-y-0.5">
            {filteredChats.map((chat) => {
              const isActive = chat.id === activeChatId;
              const lastTs = chat.lastMessage?.createdAt;
              return (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => onSelectChat(chat.id)}
                  className={`w-full min-h-[68px] flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                    isActive
                      ? 'bg-teal-50 dark:bg-teal-950/50'
                      : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/60 active:bg-slate-100 dark:active:bg-slate-800'
                  }`}
                >
                  <Avatar
                    name={chat.title}
                    color={chat.peer?.avatarColor}
                    online={chat.peer?.online}
                    isGroup={chat.type === 'general'}
                    size="md"
                  />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[15px] truncate ${
                          isActive
                            ? 'font-semibold text-teal-950 dark:text-teal-100'
                            : 'font-semibold text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {chat.title}
                      </span>
                      {lastTs && (
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                          {formatChatListTime(lastTs)}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <div className="text-[13px] min-w-0 flex-1 flex">
                        {renderPreview(chat)}
                      </div>
                      {chat.unreadCount > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-teal-700 dark:bg-teal-500 text-white text-[11px] font-semibold tabular-nums flex items-center justify-center shrink-0">
                          {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer user bar */}
      <footer className="shrink-0 p-2.5 border-t border-slate-100 dark:border-slate-800/80 pb-safe">
        <button
          type="button"
          onClick={onOpenProfile}
          className="w-full min-h-[52px] flex items-center gap-3 px-2.5 py-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors text-left"
        >
          <Avatar name={me.name} color={me.avatarColor} online size="sm" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {me.name}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              @{me.login}
            </p>
          </div>
          <span className="text-xs font-medium text-slate-400 dark:text-slate-500 shrink-0">
            Профиль
          </span>
        </button>
      </footer>
    </aside>
  );
}
