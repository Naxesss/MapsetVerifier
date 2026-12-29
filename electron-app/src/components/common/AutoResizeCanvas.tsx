import React, { useEffect, useLayoutEffect, useRef } from 'react';

interface AutoResizeCanvasProps {
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  className?: string;
  style?: React.CSSProperties;
  // Optional: Use fixed resolution and scale with CSS instead of redrawing on resize
  fixedWidth?: number;
  fixedHeight?: number;
  minHeight?: number | string;
  /** When provided, redraw only when these values change instead of when `draw` identity changes. */
  redrawDeps?: readonly unknown[];
  /** Caps backing-store resolution. Timeline tiles pass 1 so a 4096px tile is not doubled on retina. */
  maxPixelRatio?: number;
  /**
   * With fixed dimensions: a canvas outside the window is drawn when the page is idle rather than
   * right away, so a redraw of many canvases (a zoom) only holds up the frame for those in sight.
   * `draw` must then clear the canvas itself, as one of the same size is not cleared for it.
   */
  deferOffscreen?: boolean;
  /**
   * Whether the canvas is in sight right now, when the caller knows better than the browser.
   * The browser reports a canvas coming into sight a frame late, so one that a zoom or a move
   * brought in would keep its old picture for a frame: a flicker.
   */
  isInView?: () => boolean;
}

/** An off-screen canvas is drawn by this time at the latest, even if the page never idles. */
const OFFSCREEN_DRAW_TIMEOUT_MS = 300;

/**
 * Whether each canvas shows in the window, as last reported. Asking the page instead would make
 * it lay itself out again for every canvas that redraws, which a zoom of many rows felt.
 */
const inWindow = new WeakMap<Element, boolean>();
/** Paints held back for a canvas out of sight, run as soon as it comes into view. */
const heldPaints = new WeakMap<Element, () => void>();
let visibilityObserver: IntersectionObserver | null = null;

function observeVisibility(element: Element) {
  visibilityObserver ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      inWindow.set(entry.target, entry.isIntersecting);
      const held = entry.isIntersecting ? heldPaints.get(entry.target) : undefined;
      if (held) {
        heldPaints.delete(entry.target);
        held();
      }
    }
  });
  visibilityObserver.observe(element);
  return () => {
    visibilityObserver?.unobserve(element);
    inWindow.delete(element);
    heldPaints.delete(element);
  };
}

const AutoResizeCanvas: React.FC<AutoResizeCanvasProps> = ({
  draw,
  className,
  style,
  fixedWidth,
  fixedHeight,
  redrawDeps,
  maxPixelRatio,
  deferOffscreen = false,
  isInView,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const resizeTimeoutRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const drawRef = useRef(draw);

  useEffect(() => {
    const container = containerRef.current;
    if (!deferOffscreen || !container) {
      return;
    }
    return observeVisibility(container);
  }, [deferOffscreen]);

  const isInViewRef = useRef(isInView);
  useLayoutEffect(() => {
    drawRef.current = draw;
    isInViewRef.current = isInView;
  }, [draw, isInView]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;

    if (!container || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const paint = (width: number, height: number) => {
      try {
        drawRef.current(ctx, width, height);
      } catch (error) {
        console.error('Error drawing canvas:', error);
      }
    };

    // If fixed dimensions are provided, use them and scale with CSS
    if (fixedWidth && fixedHeight) {
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        maxPixelRatio ?? Number.POSITIVE_INFINITY
      );

      // Set canvas internal resolution to fixed size (high quality). Setting it frees and
      // allocates the whole buffer even when unchanged, which a large tile feels, so only on a change.
      const pixelWidth = fixedWidth * ratio;
      const pixelHeight = fixedHeight * ratio;
      const resized = canvas.width !== pixelWidth || canvas.height !== pixelHeight;
      if (resized || !deferOffscreen) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }

      // CSS will scale to fit container
      canvas.style.width = '100%';
      canvas.style.height = '100%';

      // Normalize scaling
      ctx.resetTransform?.();
      ctx.scale(ratio, ratio);

      const paintFixed = () => paint(fixedWidth, fixedHeight);
      // Not yet reported counts as in sight: a canvas that just appeared is drawn right away.
      const offscreen = isInViewRef.current
        ? !isInViewRef.current()
        : inWindow.get(container) === false;
      if (deferOffscreen && offscreen) {
        let idle = 0;
        const paintOnce = () => {
          window.cancelIdleCallback(idle);
          heldPaints.delete(container);
          paintFixed();
        };
        heldPaints.set(container, paintOnce);
        idle = window.requestIdleCallback(paintOnce, { timeout: OFFSCREEN_DRAW_TIMEOUT_MS });
        return () => {
          window.cancelIdleCallback(idle);
          heldPaints.delete(container);
        };
      }

      paintFixed();

      // No need for ResizeObserver - canvas scales with CSS
      return;
    }

    // Otherwise, use dynamic resizing (original behavior)
    const resize = () => {
      const rect = container.getBoundingClientRect();
      const { width, height } = rect;

      // Skip if dimensions are invalid
      if (width === 0 || height === 0) return;

      const ratio = Math.min(
        window.devicePixelRatio || 1,
        maxPixelRatio ?? Number.POSITIVE_INFINITY
      );

      // Adjust canvas internal resolution (crisp on retina screens)
      canvas.width = width * ratio;
      canvas.height = height * ratio;

      // CSS size remains normal
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      // Normalize scaling
      ctx.resetTransform?.(); // modern API
      ctx.scale(ratio, ratio);

      paint(width, height);
    };

    // Debounced resize handler to reduce lag during resizing
    const debouncedResize = () => {
      // Cancel any pending resize
      if (resizeTimeoutRef.current !== null) {
        window.clearTimeout(resizeTimeoutRef.current);
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }

      // Use requestAnimationFrame for immediate visual update
      rafRef.current = window.requestAnimationFrame(() => {
        // Then debounce the expensive draw operation
        resizeTimeoutRef.current = window.setTimeout(() => {
          resize();
        }, 100); // 100ms debounce
      });
    };

    const observer = new ResizeObserver(debouncedResize);
    observer.observe(container);

    // initial call
    resize();

    return () => {
      observer.disconnect();
      if (resizeTimeoutRef.current !== null) {
        window.clearTimeout(resizeTimeoutRef.current);
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, [fixedWidth, fixedHeight, maxPixelRatio, deferOffscreen, ...(redrawDeps ?? [draw])]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ width: '100%', height: '100%', ...style }}
    >
      <canvas ref={canvasRef} />
    </div>
  );
};

export default AutoResizeCanvas;
