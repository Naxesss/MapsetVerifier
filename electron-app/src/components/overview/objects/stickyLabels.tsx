import { createContext, useContext, useLayoutEffect, useRef } from 'react';
import type { HorizontalScroller } from './horizontalView.tsx';
import type { CSSProperties, ReactNode } from 'react';

type Entry = {
  /** Where the text sits in the scrolled content when not moved, or null until measured. */
  naturalX: number | null;
  /** How far it may move before it would leave its area. */
  maxShift: number;
  /** Its distance from the view's left edge while it sticks. */
  stickLeft: number;
  shift: number;
};

/**
 * Keeps area names in sight at the left of the view while their area runs on, like CSS sticky.
 *
 * The browser has to place every sticky element again on every frame the view moves, and the
 * Hitsounds window has close to a hundred of them. This instead moves only the few names whose area
 * crosses the left edge right now, from numbers measured once, so a frame costs some arithmetic.
 */
export class StickyLabels {
  private readonly entries = new Map<HTMLElement, Entry>();
  private scroller: HorizontalScroller | null = null;
  private needsMeasure = false;
  private measureFrame = 0;

  attach(scroller: HorizontalScroller) {
    this.scroller = scroller;
    const handleScroll = () => this.update();
    scroller.addEventListener('scroll', handleScroll, { passive: true });
    this.scheduleMeasure();
    return () => {
      scroller.removeEventListener('scroll', handleScroll);
      cancelAnimationFrame(this.measureFrame);
      this.measureFrame = 0;
      this.scroller = null;
    };
  }

  register(element: HTMLElement, stickLeft: number) {
    this.entries.set(element, { naturalX: null, maxShift: 0, stickLeft, shift: 0 });
    element.style.transform = '';
    this.scheduleMeasure();
    return () => {
      this.entries.delete(element);
    };
  }

  /** Moves the names to where the view is now. Cheap enough to call on every frame. */
  update() {
    const scroller = this.scroller;
    if (!scroller) {
      return;
    }
    if (this.needsMeasure) {
      this.measure(scroller);
    }
    const scrollLeft = scroller.scrollLeft;
    for (const [element, entry] of this.entries) {
      if (entry.naturalX === null) {
        continue;
      }
      const wanted = scrollLeft + entry.stickLeft - entry.naturalX;
      const exact = Math.min(Math.max(wanted, 0), entry.maxShift);
      const shift = scroller.subpixel ? exact : Math.round(exact);
      if (shift !== entry.shift) {
        entry.shift = shift;
        element.style.transform = shift ? `translateX(${shift}px)` : '';
      }
    }
  }

  /** Many names mount at once, so they are measured together a frame later in one go. */
  private scheduleMeasure() {
    this.needsMeasure = true;
    if (!this.measureFrame && this.scroller) {
      this.measureFrame = requestAnimationFrame(() => {
        this.measureFrame = 0;
        this.update();
      });
    }
  }

  /** Only reads, so the browser lays the page out at most once for all of them. */
  private measure(scroller: HorizontalScroller) {
    this.needsMeasure = false;
    const scrollerRect = scroller.getBoundingClientRect();
    const toContentX = (viewportX: number) => viewportX - scrollerRect.left + scroller.scrollLeft;
    for (const [element, entry] of this.entries) {
      if (entry.naturalX !== null) {
        continue;
      }
      const area = element.parentElement;
      if (!area) {
        continue;
      }
      const rect = element.getBoundingClientRect();
      const areaRect = area.getBoundingClientRect();
      const paddingRight = parseFloat(getComputedStyle(area).paddingRight) || 0;
      const naturalX = toContentX(rect.left) - entry.shift;
      entry.naturalX = naturalX;
      entry.maxShift = Math.max(
        0,
        toContentX(areaRect.right) - paddingRight - (naturalX + rect.width)
      );
    }
  }
}

const StickyLabelsContext = createContext<StickyLabels | null>(null);

export const StickyLabelsProvider = StickyLabelsContext.Provider;

/**
 * Text that stays at the left of the view while its area (its parent) runs on. Without a
 * StickyLabels around it, it falls back to CSS sticky.
 *
 * `placement` must change whenever the area moves or resizes, so the text is measured again.
 */
export function StickyText({
  stickLeft,
  placement,
  style,
  children,
}: {
  stickLeft: number;
  placement: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const stickyLabels = useContext(StickyLabelsContext);
  const ref = useRef<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    if (!stickyLabels || !ref.current) {
      return;
    }
    return stickyLabels.register(ref.current, stickLeft);
  }, [placement, stickLeft, stickyLabels]);

  return (
    <span
      ref={ref}
      style={{
        ...style,
        ...(stickyLabels ? { position: 'relative' } : { position: 'sticky', left: stickLeft }),
      }}
    >
      {children}
    </span>
  );
}
