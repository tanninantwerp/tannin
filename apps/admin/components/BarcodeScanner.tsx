'use client';

import { useEffect, useRef, useState } from 'react';
import { BARCODE_FORMATS, cleanBarcode, ScanGate } from '@/lib/barcode';

/**
 * The camera, reading barcodes.
 *
 * iOS Safari has no BarcodeDetector, so the reading is done by zxing-wasm (the
 * free, MIT-licensed ZXing reader, through the `barcode-detector` package),
 * loaded only when a scanner opens. Its .wasm file is served from this site
 * (public/zxing), not from a CDN. Where the browser has its own detector
 * (Chrome on Android) that one is used.
 */

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

let detectorPromise: Promise<Detector> | null = null;

async function makeDetector(): Promise<Detector> {
  const native = (globalThis as { BarcodeDetector?: { new (o: unknown): Detector; getSupportedFormats(): Promise<string[]> } }).BarcodeDetector;
  if (native) {
    try {
      const supported = await native.getSupportedFormats();
      const formats = BARCODE_FORMATS.filter((f) => supported.includes(f));
      if (formats.includes('ean_13')) return new native({ formats });
    } catch {
      // Fall through to the wasm reader.
    }
  }
  const { BarcodeDetector, setZXingModuleOverrides, ZXING_WASM_VERSION } = await import('barcode-detector/ponyfill');
  setZXingModuleOverrides({
    locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? `/zxing/zxing_reader-${ZXING_WASM_VERSION}.wasm` : prefix + path),
  });
  return new BarcodeDetector({ formats: [...BARCODE_FORMATS] }) as unknown as Detector;
}

function getDetector(): Promise<Detector> {
  detectorPromise ??= makeDetector().catch((e) => {
    detectorPromise = null;
    throw e;
  });
  return detectorPromise;
}

// ── A short beep per scan. iOS only plays sound from a context opened by a tap,
// so whatever opens a scanner calls unlockBeep() in its click handler.
let audio: AudioContext | null = null;

export function unlockBeep(): void {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    void audio.resume();
  } catch {
    audio = null;
  }
}

export function beep(kind: 'ok' | 'odd' = 'ok'): void {
  if (!audio) return;
  try {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = kind === 'ok' ? 1320 : 440;
    gain.gain.setValueAtTime(0.15, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.12);
    osc.connect(gain).connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + 0.13);
    navigator.vibrate?.(40);
  } catch {
    // A missing beep is not worth an error.
  }
}

export type CameraState = 'starting' | 'live' | 'blocked' | 'none' | 'failed';

/**
 * The camera picture with a frame to aim at. Every code it reads goes to
 * `onCode` (after the ScanGate: read twice, and in counting mode only again
 * once the code has left the picture). `paused` keeps the picture but reads
 * nothing.
 */
export function CameraView({
  onCode,
  paused = false,
  counting = false,
  className = '',
}: {
  onCode: (code: string) => void;
  paused?: boolean;
  counting?: boolean;
  className?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<CameraState>('starting');
  const onCodeRef = useRef(onCode);
  const pausedRef = useRef(paused);
  onCodeRef.current = onCode;
  pausedRef.current = paused;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const gate = new ScanGate(counting ? 900 : 60_000);

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) return setState('none');
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch (e) {
        const name = (e as { name?: string }).name;
        return setState(name === 'NotAllowedError' || name === 'SecurityError' ? 'blocked' : name === 'NotFoundError' ? 'none' : 'failed');
      }
      if (stopped || !video.current) return stream.getTracks().forEach((t) => t.stop());
      video.current.srcObject = stream;
      await video.current.play().catch(() => undefined);
      let detector: Detector;
      try {
        detector = await getDetector();
      } catch {
        return setState('failed');
      }
      if (stopped) return;
      setState('live');

      const tick = async () => {
        if (stopped) return;
        const v = video.current;
        if (v && v.readyState >= 2 && !pausedRef.current) {
          try {
            const found = await detector.detect(v);
            const now = performance.now();
            for (const r of found) {
              const code = cleanBarcode(r.rawValue ?? '');
              // ZXing has already tested the check digit of EAN and UPC codes.
              if (!code) continue;
              const counted = gate.see(code, now);
              if (counted) onCodeRef.current(counted);
            }
          } catch {
            // One bad frame; the next one is 120 ms away.
          }
        }
        timer = setTimeout(tick, 120);
      };
      void tick();
    }

    void start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [counting]);

  return (
    <div className={`relative overflow-hidden rounded-xl bg-black ${className}`}>
      <video ref={video} playsInline muted autoPlay className="h-full w-full object-cover" aria-label="Camera" />
      {state === 'live' && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className={`h-[38%] w-[78%] rounded-lg border-[3px] ${paused ? 'border-white/30' : 'border-white/90'} shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]`} />
        </div>
      )}
      <p className="absolute inset-x-0 bottom-0 bg-black/55 px-3 py-2 text-center text-[length:var(--fs-label)] text-white">
        {state === 'starting' && 'Opening the camera…'}
        {state === 'live' && (paused ? 'Paused' : 'Hold the barcode or QR code inside the frame')}
        {state === 'blocked' && 'The camera is blocked. On iPhone or iPad: Settings > Safari > Camera > Allow, then open this again.'}
        {state === 'none' && 'No camera here. Type the number below instead.'}
        {state === 'failed' && 'The camera could not start. Type the number below instead.'}
      </p>
    </div>
  );
}

/** Type the number by hand, for a torn label or a code the camera will not read. */
export function TypeCode({ onCode, label = 'Or type the number' }: { onCode: (code: string) => void; label?: string }) {
  const [value, setValue] = useState('');
  function use() {
    const code = cleanBarcode(value);
    if (!code) return;
    onCode(code);
    setValue('');
  }
  return (
    <label className="grid gap-1">
      <span className="text-[length:var(--fs-label)] text-[var(--text-muted)]">{label}</span>
      <span className="flex gap-2">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              use();
            }
          }}
          inputMode="numeric"
          autoComplete="off"
          placeholder="e.g. 3760123456789"
          className="field min-h-11 min-w-0 flex-1 tabular-nums"
        />
        <button type="button" onClick={use} disabled={!value.trim()} className="btn btn-quiet min-h-11 px-4">
          Use
        </button>
      </span>
    </label>
  );
}

/** One code, then closes: the Scan barcode button on a wine or a drink. */
export function ScanBarcodeDialog({
  title,
  subtitle,
  hint = 'It is saved as soon as the camera reads it.',
  onCode,
  onClose,
}: {
  title: string;
  subtitle?: string;
  hint?: string;
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function take(code: string) {
    beep();
    onCode(code);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex justify-center bg-black/60 sm:items-start sm:px-4 sm:py-8"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex h-full w-full flex-col bg-[var(--surface-raised)] sm:h-auto sm:max-w-xl sm:rounded-xl sm:border sm:border-[var(--surface-edge)] sm:shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-edge)] px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-[length:var(--fs-emphasis)] font-semibold">{title}</h2>
            {subtitle && <p className="truncate text-[length:var(--fs-label)] text-[var(--text-muted)]">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="btn btn-quiet min-h-11 px-4">
            Cancel
          </button>
        </div>
        <div className="grid content-start gap-4 overflow-y-auto px-4 py-4">
          <CameraView onCode={take} className="aspect-[4/3] w-full" />
          <p className="text-[length:var(--fs-label)] text-[var(--text-muted)]">{hint}</p>
          <TypeCode onCode={take} />
        </div>
      </div>
    </div>
  );
}
