import { useEffect, useRef, useState } from 'react';
import { Z_INDEX } from '../../theme/layers.ts';

/** How much history each reading covers. */
const WINDOW_MS = 1000;
const REFRESH_EVERY_MS = 250;
const HIDDEN_KEY = 'frameMeterHidden';
/** A frame that took this many times the screen's refresh interval or more missed one. */
const MISSED_FACTOR = 1.5;

type Sample = { at: number; gap: number; work: number | null };

function percentile(values: number[], fraction: number) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
}

/**
 * A small frame time reading for development builds, to see how smooth the app runs on a real
 * machine. Frame = time between two frames; work = time the page itself spent on a frame (scripts,
 * layout and painting), not counting the graphics card. Ctrl+Shift+F shows or hides it.
 *
 * It writes its text straight into the page, so measuring never makes React render.
 */
export default function FrameMeter() {
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDDEN_KEY) === 'true');
  const fpsRef = useRef<HTMLSpanElement | null>(null);
  const missedRef = useRef<HTMLSpanElement | null>(null);
  const timesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey && event.code === 'KeyF') {
        event.preventDefault();
        setHidden((current) => {
          localStorage.setItem(HIDDEN_KEY, String(!current));
          return !current;
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (hidden) {
      return;
    }

    const samples: Sample[] = [];
    // The page's work on a frame ends when a message posted at its start comes back, which is
    // after the browser has done its layout and painting for that frame.
    const channel = new MessageChannel();
    let pending: Sample | null = null;
    let workStart = 0;
    channel.port1.onmessage = () => {
      if (pending) {
        pending.work = performance.now() - workStart;
        pending = null;
      }
    };

    let frame = 0;
    let lastFrame = 0;
    const tick = (time: number) => {
      frame = requestAnimationFrame(tick);
      // A frame after the window was hidden or the page was busy for long says nothing useful.
      if (lastFrame && time - lastFrame < 500) {
        const sample: Sample = { at: time, gap: time - lastFrame, work: null };
        samples.push(sample);
        pending = sample;
        workStart = performance.now();
        channel.port2.postMessage(0);
      }
      lastFrame = time;
      while (samples.length > 0 && samples[0].at < time - WINDOW_MS) {
        samples.shift();
      }
    };
    frame = requestAnimationFrame(tick);

    const show = () => {
      const gaps = samples.map((sample) => sample.gap);
      const works = samples.flatMap((sample) => (sample.work === null ? [] : [sample.work]));
      if (gaps.length < 2 || !fpsRef.current || !missedRef.current || !timesRef.current) {
        return;
      }
      const totalMs = gaps.reduce((sum, gap) => sum + gap, 0);
      // The screen's own refresh interval: the quickest frames, not the average.
      const refreshMs = percentile(gaps, 0.1);
      const missed = gaps.filter((gap) => gap >= refreshMs * MISSED_FACTOR).length;
      const missedPercent = Math.round((missed / gaps.length) * 100);

      fpsRef.current.textContent = `${Math.round((gaps.length / totalMs) * 1000)} fps`;
      missedRef.current.textContent = `missed ${missedPercent}%`;
      missedRef.current.style.color =
        missedPercent >= 10 ? '#ff6b6b' : missedPercent >= 3 ? '#ffa94d' : '';
      timesRef.current.textContent =
        `frame ${percentile(gaps, 0.5).toFixed(1)}/${Math.max(...gaps).toFixed(1)} ms · ` +
        `work ${percentile(works, 0.5).toFixed(1)}/${Math.max(0, ...works).toFixed(1)} ms`;
    };
    const interval = window.setInterval(show, REFRESH_EVERY_MS);

    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(interval);
      channel.port1.close();
    };
  }, [hidden]);

  if (hidden) {
    return null;
  }

  return (
    <div
      aria-hidden
      style={{
        position: 'fixed',
        top: 6,
        right: 250,
        zIndex: Z_INDEX.devOverlay,
        padding: '2px 8px',
        borderRadius: 4,
        background: 'rgba(0, 0, 0, 0.55)',
        color: 'var(--mantine-color-dimmed)',
        font: '11px/16px ui-monospace, SFMono-Regular, Consolas, monospace',
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
      }}
    >
      <div>
        <span ref={fpsRef}>– fps</span> · <span ref={missedRef}>missed –</span>
      </div>
      <div ref={timesRef}>frame – · work –</div>
    </div>
  );
}
