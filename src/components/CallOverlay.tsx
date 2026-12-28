import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Phone,
  PhoneOff,
  RefreshCw,
  Video,
  VideoOff,
} from 'lucide-react';
import { formatDuration } from '../lib/format';
import type { CallType, UserPublic } from '../shared/types';
import { Avatar } from './Avatar';

export type CallPhase = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'active';

export interface ActiveCallUiState {
  phase: CallPhase;
  callId: string;
  chatId: string;
  callType: CallType;
  peer: UserPublic;
  isMuted: boolean;
  isCameraOff: boolean;
  isScreenSharing: boolean;
  facingMode: 'user' | 'environment';
  remoteHasVideo: boolean;
  statusText: string;
}

interface CallOverlayProps {
  call: ActiveCallUiState;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  onAccept: () => void;
  onReject: () => void;
  onHangup: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onSwitchCamera: () => void;
  onToggleScreenShare: () => void;
}

export function CallOverlay({
  call,
  localStream,
  remoteStream,
  onAccept,
  onReject,
  onHangup,
  onToggleMute,
  onToggleCamera,
  onSwitchCamera,
  onToggleScreenShare,
}: CallOverlayProps) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const [durationSec, setDurationSec] = useState(0);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, call.isCameraOff, call.phase]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream;
      if (remoteStream) {
        remoteAudioRef.current.play().catch(() => {});
      }
    }
  }, [remoteStream, call.remoteHasVideo, call.phase]);

  useEffect(() => {
    if (call.phase !== 'active') {
      setDurationSec(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setDurationSec(Math.floor((Date.now() - started) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [call.phase, call.callId]);

  if (call.phase === 'idle') return null;

  const isVideo = call.callType === 'video';
  const canScreenShare =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);

  // Incoming call modal
  if (call.phase === 'incoming') {
    return (
      <div
        className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-md flex flex-col items-center justify-between px-6 py-12 pt-safe pb-safe text-white"
        role="dialog"
        aria-modal="true"
        aria-label="Входящий звонок"
      >
        <div className="text-center">
          <p className="text-sm font-medium text-teal-300">
            {isVideo ? 'Входящий видеозвонок' : 'Входящий аудиозвонок'}
          </p>
        </div>

        <div className="flex flex-col items-center">
          <div className="relative flex items-center justify-center">
            <span className="absolute w-32 h-32 rounded-full border border-teal-400/50 animate-call-ring" />
            <span
              className="absolute w-40 h-40 rounded-full border border-teal-400/25 animate-call-ring"
              style={{ animationDelay: '0.5s' }}
            />
            <Avatar name={call.peer.name} color={call.peer.avatarColor} size="xl" />
          </div>
          <h2 className="mt-7 text-2xl sm:text-3xl font-bold tracking-tight text-center">
            {call.peer.name}
          </h2>
          <p className="mt-1.5 text-sm text-slate-300">@{call.peer.login}</p>
        </div>

        <div className="flex items-center justify-center gap-10 sm:gap-14 w-full max-w-sm">
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={onReject}
              className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 text-white flex items-center justify-center shadow-lg transition-all"
              aria-label="Отклонить звонок"
            >
              <PhoneOff className="w-7 h-7" />
            </button>
            <span className="text-xs text-slate-300">Отклонить</span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={onAccept}
              className="w-16 h-16 rounded-full bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white flex items-center justify-center shadow-lg transition-all"
              aria-label="Ответить на звонок"
            >
              {isVideo ? <Video className="w-7 h-7" /> : <Phone className="w-7 h-7" />}
            </button>
            <span className="text-xs text-slate-300">Ответить</span>
          </div>
        </div>
      </div>
    );
  }

  // Outgoing / Connecting / Active call overlay
  return (
    <div
      className="fixed inset-0 z-[70] bg-[#0B1117] text-white flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Звонок"
    >
      {/* Hidden audio element ensures remote audio always plays reliably on Chrome */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Main Media Area */}
      <div className="relative flex-1 flex items-center justify-center overflow-hidden bg-gradient-to-b from-[#0E1720] to-[#080D12]">
        {/* Remote Video */}
        {isVideo && remoteStream && call.remoteHasVideo ? (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="flex flex-col items-center justify-center px-6 text-center">
            <div className="relative flex items-center justify-center">
              {(call.phase === 'outgoing' || call.phase === 'connecting') && (
                <span className="absolute w-32 h-32 rounded-full border border-teal-400/40 animate-call-ring" />
              )}
              <Avatar name={call.peer.name} color={call.peer.avatarColor} size="xl" />
            </div>
            <h2 className="mt-6 text-2xl sm:text-3xl font-bold tracking-tight">
              {call.peer.name}
            </h2>
            <p className="mt-2 text-sm text-slate-300 font-mono tabular-nums">
              {call.phase === 'active'
                ? formatDuration(durationSec)
                : call.statusText || 'Соединение...'}
            </p>
          </div>
        )}

        {/* Top Header Overlay (when remote video is visible) */}
        <div className="absolute top-0 inset-x-0 pt-safe px-5 py-4 bg-gradient-to-b from-slate-950/75 to-transparent flex items-center justify-between gap-4 pointer-events-none">
          <div className="min-w-0">
            {isVideo && call.remoteHasVideo && (
              <>
                <p className="font-semibold text-base truncate">{call.peer.name}</p>
                <p className="text-xs text-slate-200/90 font-mono tabular-nums">
                  {call.phase === 'active'
                    ? formatDuration(durationSec)
                    : call.statusText || 'Соединение...'}
                </p>
              </>
            )}
          </div>
        </div>

        {/* Local Video PiP */}
        {isVideo && localStream && !call.isCameraOff && (
          <div className="absolute bottom-4 right-4 sm:bottom-6 sm:right-6 w-28 h-40 sm:w-44 sm:h-32 rounded-2xl overflow-hidden border border-white/20 bg-slate-900 shadow-2xl">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${
                call.facingMode === 'user' && !call.isScreenSharing ? '-scale-x-100' : ''
              }`}
            />
          </div>
        )}
      </div>

      {/* Bottom Controls Bar */}
      <div className="shrink-0 bg-[#0B1117]/95 border-t border-white/10 px-4 py-5 pb-safe">
        <div className="max-w-lg mx-auto flex items-center justify-center gap-3 sm:gap-4 flex-wrap">
          <button
            type="button"
            onClick={onToggleMute}
            className={`w-13 h-13 min-w-[52px] min-h-[52px] rounded-full flex items-center justify-center transition-colors ${
              call.isMuted
                ? 'bg-white text-slate-900'
                : 'bg-white/12 hover:bg-white/20 text-white'
            }`}
            title={call.isMuted ? 'Включить микрофон' : 'Выключить микрофон'}
            aria-label={call.isMuted ? 'Включить микрофон' : 'Выключить микрофон'}
          >
            {call.isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          {isVideo && (
            <button
              type="button"
              onClick={onToggleCamera}
              className={`w-13 h-13 min-w-[52px] min-h-[52px] rounded-full flex items-center justify-center transition-colors ${
                call.isCameraOff
                  ? 'bg-white text-slate-900'
                  : 'bg-white/12 hover:bg-white/20 text-white'
              }`}
              title={call.isCameraOff ? 'Включить камеру' : 'Выключить камеру'}
              aria-label={call.isCameraOff ? 'Включить камеру' : 'Выключить камеру'}
            >
              {call.isCameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
            </button>
          )}

          {isVideo && !call.isScreenSharing && (
            <button
              type="button"
              onClick={onSwitchCamera}
              className="w-13 h-13 min-w-[52px] min-h-[52px] rounded-full bg-white/12 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
              title="Переключить камеру"
              aria-label="Переключить камеру"
            >
              <RefreshCw className="w-5 h-5" />
            </button>
          )}

          {isVideo && canScreenShare && (
            <button
              type="button"
              onClick={onToggleScreenShare}
              className={`hidden sm:flex w-13 h-13 min-w-[52px] min-h-[52px] rounded-full items-center justify-center transition-colors ${
                call.isScreenSharing
                  ? 'bg-teal-600 text-white'
                  : 'bg-white/12 hover:bg-white/20 text-white'
              }`}
              title={call.isScreenSharing ? 'Остановить показ экрана' : 'Показать экран'}
              aria-label={call.isScreenSharing ? 'Остановить показ экрана' : 'Показать экран'}
            >
              {call.isScreenSharing ? (
                <MonitorOff className="w-5 h-5" />
              ) : (
                <Monitor className="w-5 h-5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onHangup}
            className="w-14 h-14 min-w-[56px] min-h-[56px] rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 text-white flex items-center justify-center shadow-lg transition-all"
            title="Завершить звонок"
            aria-label="Завершить звонок"
          >
            <PhoneOff className="w-6 h-6" />
          </button>
        </div>
      </div>
    </div>
  );
}
