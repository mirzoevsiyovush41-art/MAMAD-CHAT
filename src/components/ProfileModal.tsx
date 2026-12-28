import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Check, Copy, LogOut, Moon, Sun, Volume2, VolumeX, X } from 'lucide-react';
import { updateProfile } from '../lib/api';
import { AVATAR_COLORS } from '../lib/format';
import type { UserPublic } from '../shared/types';
import { Avatar } from './Avatar';

interface ProfileModalProps {
  open: boolean;
  user: UserPublic;
  isDark: boolean;
  soundEnabled: boolean;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onUserUpdated: (user: UserPublic) => void;
  onLogout: () => void;
  onClose: () => void;
}

export function ProfileModal({
  open,
  user,
  isDark,
  soundEnabled,
  onToggleTheme,
  onToggleSound,
  onUserUpdated,
  onLogout,
  onClose,
}: ProfileModalProps) {
  const [name, setName] = useState(user.name);
  const [bio, setBio] = useState(user.bio);
  const [color, setColor] = useState(user.avatarColor);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setName(user.name);
      setBio(user.bio);
      setColor(user.avatarColor);
      setError('');
      setSaved(false);
    }
  }, [open, user]);

  if (!open) return null;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSaved(false);
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError('Имя должно содержать минимум 2 символа');
      return;
    }
    setSaving(true);
    try {
      const res = await updateProfile({ name: trimmed, bio: bio.trim(), avatarColor: color });
      onUserUpdated(res.user);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyLogin = async () => {
    try {
      await navigator.clipboard.writeText(user.login);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <div
        className="w-full sm:max-w-md max-h-[90vh] bg-white dark:bg-[#111820] rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-2.5" />
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800">
          <h2 id="profile-modal-title" className="text-lg font-semibold text-slate-900 dark:text-white">
            Профиль и настройки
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

        <div className="overflow-y-auto chat-scroll p-5 pb-safe space-y-6">
          {/* Header identity */}
          <div className="flex items-center gap-4">
            <Avatar name={name || user.name} color={color} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-lg text-slate-900 dark:text-white truncate">
                {name || user.name}
              </p>
              <button
                type="button"
                onClick={handleCopyLogin}
                className="mt-0.5 inline-flex items-center gap-1.5 text-sm text-teal-700 dark:text-teal-400 hover:underline"
              >
                <span>@{user.login}</span>
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied && <span className="text-xs">Скопировано</span>}
              </button>
            </div>
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label
                htmlFor="profile-name"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Имя
              </label>
              <input
                id="profile-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-700/80 text-[15px] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              />
            </div>

            <div>
              <label
                htmlFor="profile-bio"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                О себе
              </label>
              <input
                id="profile-bio"
                type="text"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                maxLength={160}
                placeholder="Короткая подпись"
                className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-700/80 text-[15px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              />
            </div>

            <div>
              <span className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                Цвет аватара
              </span>
              <div className="flex flex-wrap gap-2">
                {AVATAR_COLORS.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setColor(swatch)}
                    style={{ backgroundColor: swatch }}
                    className={`w-9 h-9 rounded-full flex items-center justify-center transition-transform ${
                      color === swatch
                        ? 'ring-2 ring-offset-2 ring-teal-600 dark:ring-offset-[#111820] scale-105'
                        : 'hover:scale-105'
                    }`}
                    aria-label="Выбрать цвет аватара"
                  >
                    {color === swatch && <Check className="w-4 h-4 text-white" />}
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full h-11 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white font-semibold text-sm transition-colors disabled:opacity-60"
            >
              {saving ? 'Сохранение...' : saved ? 'Сохранено' : 'Сохранить изменения'}
            </button>
          </form>

          {/* Preferences */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-1">
            <button
              type="button"
              onClick={onToggleTheme}
              className="w-full min-h-[48px] flex items-center justify-between px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-slate-800 dark:text-slate-200">
                {isDark ? <Moon className="w-4 h-4 text-slate-500" /> : <Sun className="w-4 h-4 text-slate-500" />}
                Тёмная тема
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {isDark ? 'Вкл' : 'Выкл'}
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleSound}
              className="w-full min-h-[48px] flex items-center justify-between px-3 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-slate-800 dark:text-slate-200">
                {soundEnabled ? (
                  <Volume2 className="w-4 h-4 text-slate-500" />
                ) : (
                  <VolumeX className="w-4 h-4 text-slate-500" />
                )}
                Звуки сообщений и звонков
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {soundEnabled ? 'Вкл' : 'Выкл'}
              </span>
            </button>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onLogout}
              className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-medium text-sm transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Выйти из аккаунта
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
