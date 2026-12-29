import { Box } from '@mantine/core';
import { useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import { getWheelStepDirection } from '../hooks/useTimelineWheelSeek.ts';

/** How quickly a wheel scroll settles: most of the way there in about three times this. */
const GLIDE_TIME_MS = 40;

interface TimelinePlaybackGuardProps {
  adjustZoom: (direction: -1 | 1) => void;
  onStep: (direction: -1 | 1) => void;
  /** The timeline's own drag, so it can still be dragged while it plays. */
  pan: {
    isPanningTimeline: boolean;
    handleMouseDown: (event: ReactMouseEvent<HTMLDivElement>) => void;
    handleMouseMove: (event: ReactMouseEvent<HTMLDivElement>) => void;
    stopDragging: () => void;
  };
  /** A scroll area under the guard that a plain scroll should still move up and down. */
  verticalScrollRef?: React.RefObject<HTMLElement | null>;
  /** Where the guard sits, when it shouldn't cover everything (inset 0). */
  area?: { top?: number; left?: number; right?: number; height?: number };
}

/**
 * Laid over the timeline while it plays, which keeps clicks and hover cards off the moving rows.
 * Dragging still works, and moves the song along with the view. A plain scroll is left alone so
 * that it still scrolls the page, or moves the given scroll area up and down.
 */
export default function TimelinePlaybackGuard({
  adjustZoom,
  onStep,
  pan,
  verticalScrollRef,
  area,
}: TimelinePlaybackGuardProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }

    // Glides to where the wheel points, a little each frame. The browser's own smooth scroll
    // can't be used: the player moves the view sideways every frame, which cancels it.
    let target: number | null = null;
    let frame = 0;
    let lastTime = 0;
    const glide = (time: number) => {
      const scroller = verticalScrollRef?.current;
      if (!scroller || target === null) {
        frame = 0;
        target = null;
        return;
      }
      const elapsed = lastTime ? Math.min(50, time - lastTime) : 16;
      lastTime = time;
      const distance = target - scroller.scrollTop;
      if (Math.abs(distance) < 0.5) {
        scroller.scrollTop = target;
        frame = 0;
        target = null;
        return;
      }
      scroller.scrollTop += distance * (1 - Math.exp(-elapsed / GLIDE_TIME_MS));
      frame = requestAnimationFrame(glide);
    };

    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        if (!event.shiftKey && event.deltaY !== 0) {
          adjustZoom(event.deltaY < 0 ? 1 : -1);
        }
        return;
      }

      const direction = getWheelStepDirection(event);
      if (direction !== null) {
        event.preventDefault();
        onStep(direction);
        return;
      }

      const scroller = verticalScrollRef?.current;
      if (scroller && event.deltaY !== 0) {
        event.preventDefault();
        const maxTop = scroller.scrollHeight - scroller.clientHeight;
        target = Math.max(0, Math.min(maxTop, (target ?? scroller.scrollTop) + event.deltaY));
        if (!frame) {
          lastTime = 0;
          frame = requestAnimationFrame(glide);
        }
      }
    };

    element.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      element.removeEventListener('wheel', handleWheel);
      if (frame) {
        cancelAnimationFrame(frame);
      }
    };
  }, [adjustZoom, onStep, verticalScrollRef]);

  return (
    <Box
      ref={ref}
      pos="absolute"
      inset={area ? undefined : 0}
      top={area?.top ?? 0}
      left={area?.left ?? 0}
      right={area?.right ?? 0}
      h={area?.height}
      bottom={area?.height === undefined ? 0 : undefined}
      onMouseDown={pan.handleMouseDown}
      onMouseMove={pan.handleMouseMove}
      onMouseUp={pan.stopDragging}
      style={{ zIndex: 12, cursor: pan.isPanningTimeline ? 'grabbing' : 'grab' }}
    />
  );
}
