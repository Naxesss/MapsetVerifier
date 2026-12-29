import { createContext, useContext, useLayoutEffect, useRef } from 'react';
import type { CSSProperties, ReactNode } from 'react';

/**
 * What the timeline hooks need from whatever moves the view sideways: a scroll area, or a
 * {@link TimelineHorizontalView}.
 */
export type HorizontalScroller = {
  scrollLeft: number;
  readonly clientWidth: number;
  readonly scrollWidth: number;
  scrollTo(options: ScrollToOptions): void;
  getBoundingClientRect(): DOMRect;
  addEventListener(type: 'scroll', listener: () => void, options?: AddEventListenerOptions): void;
  removeEventListener(type: 'scroll', listener: () => void): void;
  /** Set when positions between whole pixels show as such, so they shouldn't be rounded. */
  readonly subpixel?: boolean;
};

/** How long a smooth `scrollTo` takes. */
const SMOOTH_SCROLL_MS = 260;

/**
 * Moves a timeline sideways by sliding its tracks with a transform instead of scrolling it.
 *
 * Scrolling makes the browser redo the scroll area's work on every frame (sticky columns, scroll
 * events) and only moves by whole pixels, which shows as uneven steps when the song plays slowly
 * across the screen. A transform is moved by the graphics card alone, and by fractions of a pixel.
 *
 * It reads like a scroll area (`scrollLeft`, `scrollWidth`, `scroll` events), so the hooks that move
 * a timeline work on either. The tracks are laid out as the scrolled content would be: their x = 0
 * is the view's left edge when `scrollLeft` is 0.
 */
export class TimelineHorizontalView extends EventTarget implements HorizontalScroller {
  readonly subpixel = true;

  private element: HTMLElement | null = null;
  private contentWidth = 0;
  private x = 0;
  private readonly tracks = new Set<HTMLElement>();
  private notifyQueued = false;
  private smoothFrame = 0;
  private width = 0;
  private resizeObserver: ResizeObserver | null = null;

  /** The visible area: its size and place on the page are the view's. */
  setElement(element: HTMLElement | null) {
    if (element === this.element) {
      return;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.element = element;
    this.width = element?.clientWidth ?? 0;
    if (element) {
      // Kept from the observer: reading the width mid-update would make the browser lay the page
      // out early, once more per zoom step.
      this.resizeObserver = new ResizeObserver(() => {
        this.width = element.clientWidth;
        this.clamp();
      });
      this.resizeObserver.observe(element);
    }
    this.clamp();
  }

  /** How wide the content would be in a scroll area. Shrinking it can move the view, as there. */
  setContentWidth(width: number) {
    this.contentWidth = width;
    this.clamp();
  }

  get clientWidth() {
    return this.width;
  }

  get scrollWidth() {
    return Math.max(this.contentWidth, this.clientWidth);
  }

  get scrollLeft() {
    return this.x;
  }

  set scrollLeft(value: number) {
    this.cancelSmooth();
    this.moveTo(value);
  }

  scrollTo(options: ScrollToOptions) {
    if (options.left === undefined) {
      return;
    }
    if (options.behavior !== 'smooth') {
      this.scrollLeft = options.left;
      return;
    }

    this.cancelSmooth();
    const from = this.x;
    const to = this.clampValue(options.left);
    const startTime = performance.now();
    const step = (time: number) => {
      const progress = Math.min(1, Math.max(0, time - startTime) / SMOOTH_SCROLL_MS);
      const eased = 1 - (1 - progress) ** 3;
      this.moveTo(from + (to - from) * eased);
      this.smoothFrame = progress < 1 ? requestAnimationFrame(step) : 0;
    };
    this.smoothFrame = requestAnimationFrame(step);
  }

  getBoundingClientRect() {
    return this.element?.getBoundingClientRect() ?? new DOMRect();
  }

  /** Slides `track` along with the view until the returned function is called. */
  addTrack(track: HTMLElement) {
    this.tracks.add(track);
    this.writeTrack(track);
    return () => {
      this.tracks.delete(track);
    };
  }

  dispose() {
    this.cancelSmooth();
    this.tracks.clear();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  private moveTo(value: number) {
    const next = this.clampValue(value);
    if (next === this.x) {
      return;
    }
    this.x = next;
    for (const track of this.tracks) {
      this.writeTrack(track);
    }
    // Told once per change, after the current task: whoever moved the view can note where it put
    // it first (as with a scroll area), and everything that follows it still moves before the
    // frame is painted.
    if (!this.notifyQueued) {
      this.notifyQueued = true;
      queueMicrotask(() => {
        this.notifyQueued = false;
        this.dispatchEvent(new Event('scroll'));
      });
    }
  }

  private writeTrack(track: HTMLElement) {
    track.style.transform = `translate3d(${-this.x}px, 0, 0)`;
  }

  private clamp() {
    this.moveTo(this.x);
  }

  private clampValue(value: number) {
    const max = Math.max(0, this.scrollWidth - this.clientWidth);
    return Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : this.x;
  }

  private cancelSmooth() {
    if (this.smoothFrame) {
      cancelAnimationFrame(this.smoothFrame);
      this.smoothFrame = 0;
    }
  }
}

const HorizontalViewContext = createContext<TimelineHorizontalView | null>(null);

export const HorizontalViewProvider = HorizontalViewContext.Provider;

/** The view the timeline slides with, or null outside one. */
export function useHorizontalView() {
  return useContext(HorizontalViewContext);
}

/**
 * A layer that slides with the view. Lay out its content as it would sit in the scrolled content,
 * and put it inside a box that clips it to the visible part.
 */
export function TimelineTrack({ style, children }: { style?: CSSProperties; children: ReactNode }) {
  const view = useContext(HorizontalViewContext);
  const ref = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!view || !ref.current) {
      return;
    }
    return view.addTrack(ref.current);
  }, [view]);

  return (
    <div ref={ref} style={{ ...style, willChange: 'transform' }}>
      {children}
    </div>
  );
}
