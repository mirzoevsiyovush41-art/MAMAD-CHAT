import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, MessageCircle, Moon, Sun } from 'lucide-react';
import { loginUser, registerUser } from '../lib/api';
import type { AuthResponse } from '../shared/types';

interface AuthScreenProps {
  onSuccess: (auth: AuthResponse) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const AUTH_IMAGE = '/src/assets/images/mamad_auth_panel_1798464054855.jpg';

export function AuthScreen({ onSuccess, isDark, onToggleTheme }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanLogin = login.trim().toLowerCase();
    const cleanName = name.trim();

    if (mode === 'register' && cleanName.length < 2) {
      setError('Укажите имя (минимум 2 символа)');
      return;
    }
    if (!/^[a-z0-9_.-]{3,32}$/.test(cleanLogin)) {
      setError('Логин: от 3 до 32 символов (латиница, цифры, ., _, -)');
      return;
    }
    if (password.length < 6) {
      setError('Пароль должен содержать минимум 6 символов');
      return;
    }

    setSubmitting(true);
    try {
      const auth =
        mode === 'register'
          ? await registerUser({ name: cleanName, login: cleanLogin, password })
          : await loginUser({ login: cleanLogin, password });
      onSuccess(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось выполнить запрос');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-full h-full w-full bg-[#F5F7F9] dark:bg-[#0B1117] text-slate-900 dark:text-slate-100 flex flex-col lg:grid lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
      {/* Left: Auth Form */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between px-6 py-6 sm:px-10 sm:py-8 lg:px-14 bg-white dark:bg-[#111820] lg:border-r border-slate-200/80 dark:border-slate-800/80 min-h-full">
        {/* Top wordmark bar */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-700 dark:bg-teal-600 text-white flex items-center justify-center shrink-0">
              <MessageCircle className="w-5 h-5" />
            </div>
            <span className="text-lg font-bold tracking-tight whitespace-nowrap">
              MAMAD CHAT
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
            title={isDark ? 'Светлая тема' : 'Тёмная тема'}
            aria-label={isDark ? 'Включить светлую тему' : 'Включить тёмную тему'}
          >
            {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
        </div>

        {/* Form Container */}
        <div className="w-full max-w-[380px] mx-auto my-8 lg:my-0">
          <h1
            className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight"
            style={{ textWrap: 'balance' }}
          >
            {mode === 'login' ? 'С возвращением' : 'Создайте аккаунт'}
          </h1>
          <p className="mt-2.5 text-[15px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {mode === 'login'
              ? 'Войдите по логину и паролю, чтобы продолжить переписку и звонки.'
              : 'Быстрая регистрация без номера телефона и почты — только имя, логин и пароль.'}
          </p>

          {/* Segmented Mode Control */}
          <div
            role="tablist"
            aria-label="Выбор действия"
            className="mt-7 grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`min-h-[40px] rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-white dark:bg-[#1A2430] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Вход
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => switchMode('register')}
              className={`min-h-[40px] rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-white dark:bg-[#1A2430] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Регистрация
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            {mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Имя
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Например, Тимур"
                  maxLength={60}
                  className="w-full h-12 px-4 rounded-xl bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-700/80 text-[15px] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700 dark:focus:border-teal-500 transition-colors"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-login"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Логин
              </label>
              <input
                id="auth-login"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                placeholder="timur_98"
                maxLength={32}
                className="w-full h-12 px-4 rounded-xl bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-700/80 text-[15px] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700 dark:focus:border-teal-500 transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Пароль
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Минимум 6 символов"
                  maxLength={128}
                  className="w-full h-12 pl-4 pr-12 rounded-xl bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-700/80 text-[15px] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700 dark:focus:border-teal-500 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                  aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                >
                  {showPassword ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl px-4 py-3 text-sm bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-900/60"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-[15px] flex items-center justify-center gap-2 transition-colors active:scale-[0.99]"
            >
              <span>
                {submitting
                  ? 'Подождите...'
                  : mode === 'login'
                    ? 'Войти в чат'
                    : 'Зарегистрироваться'}
              </span>
              {!submitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
        </div>

        {/* Footer note */}
        <p className="text-xs text-slate-400 dark:text-slate-500">
          Работает в Chrome на телефоне и компьютере · Текст · Голос · Аудио и видео
        </p>
      </div>

      {/* Right: Architectural visual panel (desktop) */}
      <div className="hidden lg:flex lg:col-span-6 xl:col-span-7 relative overflow-hidden bg-gradient-to-br from-slate-200 via-teal-50 to-slate-300 dark:from-[#0D1A22] dark:via-[#11242B] dark:to-[#0A131A] items-end p-12 xl:p-16">
        {!imgFailed && (
          <img
            src={AUTH_IMAGE}
            alt="Архитектурное стекло MAMAD CHAT"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent"
          aria-hidden="true"
        />
        <div className="relative z-10 max-w-lg text-white">
          <p className="text-2xl xl:text-3xl font-semibold tracking-tight leading-snug" style={{ textWrap: 'balance' }}>
            Личные чаты, голосовые сообщения и прямые видеозвонки прямо в браузере.
          </p>
          <p className="mt-3 text-sm text-white/80 leading-relaxed">
            Открывайте на смартфоне и ПК под своим логином — сообщения доставляются мгновенно, а звонки работают напрямую через браузер.
          </p>
        </div>
      </div>
    </div>
  );
}
