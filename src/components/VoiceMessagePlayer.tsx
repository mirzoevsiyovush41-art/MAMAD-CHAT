import { useEffect, useRef, useState } from 'react';
import { Loader2, Pause, Play } from 'lucide-react';
import { fetchVoiceBlobUrl } from '../lib/api';
import { formatDuration } from '../lib/format';

interface VoiceMessagePlayerProps {
  audioId: string;
  durationSec: number;
  waveform?: number[];
  isOwn: boolean;
}

const SPEEDS = [1, 1.5, 2];

export function VoiceMessagePlayer({
  audioId,
  durationSec,
  waveform,
  isOwn,
}: VoiceMessagePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [realDuration, setRealDuration] = useState(durationSec || 1);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [error, setError] = useState('');

  const bars =
    waveform && waveform.length >= 12
      ? waveform
      : Array.from({ length: 28 }, (_, i) => 0.25 + 0.55 * Math.abs(Math.sin(i * 0.55)));

  useEffect(() => {
    setRealDuration(durationSec || 1);
  }, [durationSec]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  const ensureLoadedAndPlay = async (seekRatio?: number) => {
    setError('');
    let url = audioUrl;
    if (!url) {
      setLoading(true);
      try {
        url = await fetchVoiceBlobUrl(audioId);
        setAudioUrl(url);
      } catch {
        setError('Ошибка загрузки');
        setLoading(false);
        return;
      }
      setLoading(false);
    }

    window.setTimeout(() => {
      const el = audioRef.current;
      if (!el) return;
      el.playbackRate = SPEEDS[speedIdx];
      if (typeof seekRatio === 'number' && Number.isFinite(el.duration || realDuration)) {
        el.currentTime = Math.max(0, Math.min(1, seekRatio)) * (el.duration || realDuration);
      }
      el.play()
        .then(() => setPlaying(true))
        .catch(() => setError('Не удалось воспроизвести'));
    }, 0);
  };

  const togglePlay = async () => {
    const el = audioRef.current;
    if (playing && el) {
      el.pause();
      setPlaying(false);
      return;
    }
    if (audioUrl && el) {
      el.playbackRate = SPEEDS[speedIdx];
      try {
        await el.play();
        setPlaying(true);
      } catch {
        setError('Не удалось воспроизвести');
      }
      return;
    }
    await ensureLoadedAndPlay();
  };

  const handleSeek = (idx: number) => {
    const ratio = (idx + 0.5) / bars.length;
    const el = audioRef.current;
    if (audioUrl && el && Number.isFinite(el.duration)) {
      el.currentTime = ratio * el.duration;
      setCurrentTime(el.currentTime);
    } else {
      setCurrentTime(ratio * realDuration);
      void ensureLoadedAndPlay(ratio);
    }
  };

  const cycleSpeed = () => {
    const nextIdx = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(nextIdx);
    if (audioRef.current) {
      audioRef.current.playbackRate = SPEEDS[nextIdx];
    }
  };

  const progress = realDuration > 0 ? Math.min(1, currentTime / realDuration) : 0;

  return (
    <div className="flex items-center gap-2.5 min-w-[220px] sm:min-w-[250px] max-w-full">
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setRealDuration(d);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => {
            setPlaying(false);
            setCurrentTime(0);
          }}
          onPause={() => setPlaying(false)}
          onPlay={() => setPlaying(true)}
        />
      )}

      <button
        type="button"
        onClick={togglePlay}
        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
          isOwn
            ? 'bg-white text-teal-800 hover:bg-teal-50'
            : 'bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500'
        }`}
        aria-label={playing ? 'Пауза' : 'Воспроизвести голосовое'}
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : playing ? (
          <Pause className="w-4 h-4 fill-current" />
        ) : (
          <Play className="w-4 h-4 fill-current translate-x-[1px]" />
        )}
      </button>

      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <div
          className="h-7 flex items-center gap-[2px] cursor-pointer"
          role="slider"
          aria-label="Перемотка голосового сообщения"
          aria-valuemin={0}
          aria-valuemax={Math.round(realDuration)}
          aria-valuenow={Math.round(currentTime)}
        >
          {bars.map((amp, idx) => {
            const filled = (idx + 1) / bars.length <= progress;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleSeek(idx)}
                className={`flex-1 min-w-[2px] rounded-full transition-colors ${
                  isOwn
                    ? filled
                      ? 'bg-white'
                      : 'bg-white/35 hover:bg-white/55'
                    : filled
                      ? 'bg-teal-700 dark:bg-teal-400'
                      : 'bg-slate-300 dark:bg-slate-600 hover:bg-slate-400'
                }`}
                style={{ height: `${Math.max(20, Math.round(amp * 100))}%` }}
                aria-hidden="true"
                tabIndex={-1}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
          <span className={isOwn ? 'text-teal-50/90' : 'text-slate-500 dark:text-slate-400'}>
            {error || `${formatDuration(playing || currentTime > 0 ? currentTime : realDuration)}`}
          </span>
          <button
            type="button"
            onClick={cycleSpeed}
            className={`px-1.5 py-0.5 rounded font-semibold transition-colors ${
              isOwn
                ? 'bg-white/15 hover:bg-white/25 text-white'
                : 'bg-slate-200/70 hover:bg-slate-200 dark:bg-slate-700/70 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
            }`}
            aria-label="Скорость воспроизведения"
          >
            {SPEEDS[speedIdx]}x
          </button>
        </div>
      </div>
    </div>
  );
}
