import { useEffect, useState } from 'react';
import { MessageSquarePlus, Search, X } from 'lucide-react';
import { createOrOpenDirectChat, searchUsers } from '../lib/api';
import { formatLastSeen } from '../lib/format';
import type { ChatSummary, UserPublic } from '../shared/types';
import { Avatar } from './Avatar';

interface NewChatModalProps {
  open: boolean;
  onClose: () => void;
  onChatSelected: (chat: ChatSummary) => void;
}

export function NewChatModal({ open, onClose, onChatSelected }: NewChatModalProps) {
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [loading, setLoading] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      searchUsers(query)
        .then((list) => {
          if (!cancelled) setUsers(list);
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : 'Ошибка поиска');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  const handleStartChat = async (userId: string) => {
    setOpeningId(userId);
    setError('');
    try {
      const chat = await createOrOpenDirectChat(userId);
      onChatSelected(chat);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось открыть чат');
    } finally {
      setOpeningId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-chat-title"
    >
      <div
        className="w-full sm:max-w-md max-h-[85vh] bg-white dark:bg-[#111820] rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-2.5" />
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800">
          <h2 id="new-chat-title" className="text-lg font-semibold text-slate-900 dark:text-white">
            Новый чат
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] -mr-2 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-100 dark:border-slate-800">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск по имени или логину..."
              className="w-full h-11 pl-10 pr-4 rounded-xl bg-slate-100 dark:bg-[#0B1117] text-[15px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto chat-scroll p-2 pb-safe min-h-[240px]">
          {error && (
            <p className="px-3 py-2 text-sm text-rose-600 dark:text-rose-400">{error}</p>
          )}

          {loading ? (
            <div className="space-y-2 p-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3 p-2 animate-pulse">
                  <div className="w-11 h-11 rounded-full bg-slate-200 dark:bg-slate-800" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-32 rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-3 w-20 rounded bg-slate-100 dark:bg-slate-800/70" />
                  </div>
                </div>
              ))}
            </div>
          ) : users.length === 0 ? (
            <div className="py-12 px-6 text-center">
              <MessageSquarePlus className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                {query.trim() ? 'Никого не найдено' : 'Пока нет других пользователей'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Откройте MAMAD CHAT во втором браузере или на телефоне и зарегистрируйте ещё один аккаунт, чтобы начать личный чат.
              </p>
            </div>
          ) : (
            <div className="space-y-0.5">
              {users.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  disabled={openingId === u.id}
                  onClick={() => handleStartChat(u.id)}
                  className="w-full min-h-[60px] flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 active:bg-slate-200/70 dark:active:bg-slate-800 transition-colors text-left disabled:opacity-60"
                >
                  <Avatar name={u.name} color={u.avatarColor} online={u.online} size="md" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[15px] text-slate-900 dark:text-white truncate">
                        {u.name}
                      </span>
                      <span className="text-xs text-slate-400 dark:text-slate-500 truncate">
                        @{u.login}
                      </span>
                    </div>
                    <p
                      className={`text-xs truncate mt-0.5 ${
                        u.online
                          ? 'text-teal-700 dark:text-teal-400 font-medium'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {formatLastSeen(u.lastSeen, u.online)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
