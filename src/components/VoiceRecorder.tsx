import { useEffect, useRef, useState } from 'react';
import { Send, Trash2 } from 'lucide-react';
import { blobToBase64, formatDuration, pickSupportedAudioMime } from '../lib/format';

export interface RecordedVoicePayload {
  base64: string;
  mimeType: string;
  durationSec: number;
  waveform: number[];
}

interface VoiceRecorderProps {
  onSend: (payload: RecordedVoicePayload) => Promise<void>;
  onCancel: () => void;
  onError: (msg: string) => void;
}

export function VoiceRecorder({ onSend, onCancel, onError }: VoiceRecorderProps) {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [bars, setBars] = useState<number[]>(() => Array.from({ length: 28 }, () => 0.14));
  const [sending, setSending] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const samplesRef = useRef<number[]>([]);
  const startTimeRef = useRef<number>(Date.now());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);
  const mimeRef = useRef('audio/webm');

  const cleanupMedia = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  useEffect(() => {
    let mounted = true;
    cancelledRef.current = false;

    async function begin() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        onError('Ваш браузер не поддерживает запись аудио');
        onCancel();
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (!mounted) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const mimeType = pickSupportedAudioMime();
        mimeRef.current = mimeType || 'audio/webm';
        const options = mimeType ? { mimeType } : undefined;
        const recorder = new MediaRecorder(stream, options);
        recorderRef.current = recorder;
        chunksRef.current = [];
        samplesRef.current = [];
        startTimeRef.current = Date.now();

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };

        recorder.start(150);

        // Live waveform meter via Web Audio API
        const AudioContextCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioContextCtor) {
          const ctx = new AudioContextCtor();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          source.connect(analyser);
          const freqData = new Uint8Array(analyser.frequencyBinCount);

          let lastBarPush = 0;
          const tick = (now: number) => {
            if (!mounted) return;
            if (now - lastBarPush > 80) {
              lastBarPush = now;
              analyser.getByteFrequencyData(freqData);
              let sum = 0;
              for (let i = 0; i < freqData.length; i++) sum += freqData[i];
              const avg = sum / freqData.length / 255;
              const normalized = Math.max(0.1, Math.min(1, avg * 2.1));
              samplesRef.current.push(normalized);
              setBars((prev) => [...prev.slice(1), normalized]);
            }
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        }

        timerRef.current = window.setInterval(() => {
          const sec = (Date.now() - startTimeRef.current) / 1000;
          setElapsedSec(sec);
          if (sec >= 300) {
            handleStopAndSend();
          }
        }, 120);
      } catch (err) {
        if (!mounted) return;
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Доступ к микрофону запрещён. Разрешите его в настройках браузера.'
            : 'Не удалось получить доступ к микрофону';
        onError(msg);
        onCancel();
      }
    }

    begin();

    return () => {
      mounted = false;
      cancelledRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupMedia();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const compressWaveform = (raw: number[], targetCount = 32): number[] => {
    if (raw.length === 0) return Array.from({ length: targetCount }, () => 0.25);
    const out: number[] = [];
    for (let i = 0; i < targetCount; i++) {
      const start = Math.floor((i * raw.length) / targetCount);
      const end = Math.max(start + 1, Math.floor(((i + 1) * raw.length) / targetCount));
      let peak = 0.12;
      for (let j = start; j < end && j < raw.length; j++) {
        if (raw[j] > peak) peak = raw[j];
      }
      out.push(Math.round(Math.min(1, peak) * 100) / 100);
    }
    return out;
  };

  const handleCancel = () => {
    cancelledRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    cleanupMedia();
    onCancel();
  };

  const handleStopAndSend = () => {
    if (sending) return;
    const rec = recorderRef.current;
    if (!rec || rec.state === 'inactive') {
      onCancel();
      return;
    }

    const durationSec = Math.max(1, (Date.now() - startTimeRef.current) / 1000);
    const waveform = compressWaveform(samplesRef.current, 32);
    setSending(true);

    rec.onstop = async () => {
      cleanupMedia();
      if (cancelledRef.current) return;
      try {
        const mimeType = (rec.mimeType || mimeRef.current || 'audio/webm').split(';')[0];
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size < 200) {
          onError('Запись слишком короткая');
          onCancel();
          return;
        }
        const base64 = await blobToBase64(blob);
        await onSend({ base64, mimeType, durationSec, waveform });
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Ошибка отправки голосового');
        onCancel();
      }
    };

    try {
      rec.stop();
    } catch {
      cleanupMedia();
      onCancel();
    }
  };

  return (
    <div className="flex items-center gap-2 sm:gap-3 w-full">
      <button
        type="button"
        onClick={handleCancel}
        disabled={sending}
        className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors shrink-0 disabled:opacity-50"
        title="Отменить запись"
        aria-label="Отменить запись"
      >
        <Trash2 className="w-5 h-5" />
      </button>

      <div className="flex-1 min-w-0 h-11 px-3.5 rounded-2xl bg-slate-100 dark:bg-[#0B1117] flex items-center gap-3">
        <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
        <span className="font-mono text-sm font-medium text-slate-800 dark:text-slate-100 tabular-nums shrink-0">
          {formatDuration(elapsedSec)}
        </span>
        <div className="flex-1 h-7 flex items-center gap-[3px] overflow-hidden" aria-hidden="true">
          {bars.map((val, idx) => (
            <span
              key={idx}
              className="flex-1 min-w-[2px] rounded-full bg-teal-600/80 dark:bg-teal-400/80 transition-transform duration-75"
              style={{
                height: `${Math.max(18, Math.round(val * 100))}%`,
              }}
            />
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={handleStopAndSend}
        disabled={sending}
        className="min-w-[44px] min-h-[44px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white flex items-center justify-center transition-colors shrink-0 disabled:opacity-60"
        title="Отправить голосовое"
        aria-label="Отправить голосовое"
      >
        <Send className="w-[18px] h-[18px]" />
      </button>
    </div>
  );
}
