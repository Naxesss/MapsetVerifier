import { useCallback, useEffect, type RefObject } from 'react';
import {
  getAdjacentTimingSnapTickBySteps,
  getScrollLeftForTimestamp,
  getTimestampAtPlayhead,
} from '../timelineUtils.ts';
import type { HorizontalScroller } from '../horizontalView.tsx';

type SnapSeekWindow = {
  snapTicks: number[];
  snapClampStartMs: number;
  snapClampEndMs: number;
};

type UseTimelineWheelSeekOptions = {
  scrollRef: RefObject<HTMLDivElement | null>;
  /** Where the view is, when it isn't moved by scrolling `scrollRef`. */
  horizontalRef?: RefObject<HorizontalScroller | null>;
  timelineWidth: number;
  startTimeMs: number;
  endTimeMs: number;
  originX: number;
  /** Built from the live scroll position at seek time, so a stale React viewport cannot clamp the wrong way. */
  resolveSnapTicks: () => SnapSeekWindow;
  tickStepCount?: number;
  adjustZoom?: (direction: -1 | 1) => void;
  enabled?: boolean;
};

const MAX_SAME_PIXEL_STEPS = 512;

export function getWheelStepDirection(event: WheelEvent): 1 | -1 | null {
  const useHorizontalDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY);
  if (!event.shiftKey && !useHorizontalDelta) {
    return null;
  }

  const delta = event.shiftKey ? event.deltaY : -event.deltaX;
  if (delta === 0) {
    return null;
  }

  return delta > 0 ? 1 : -1;
}

export function useTimelineWheelSeek({
  scrollRef,
  horizontalRef,
  timelineWidth,
  startTimeMs,
  endTimeMs,
  originX,
  resolveSnapTicks,
  tickStepCount = 1,
  adjustZoom,
  enabled = true,
}: UseTimelineWheelSeekOptions) {
  const seekByDirection = useCallback(
    (direction: 1 | -1): boolean => {
      const scrollElement = horizontalRef?.current ?? scrollRef.current;
      if (!scrollElement || scrollElement.clientWidth <= 0) {
        return false;
      }

      const { snapTicks, snapClampStartMs, snapClampEndMs } = resolveSnapTicks();
      if (snapTicks.length === 0) {
        return false;
      }

      const viewportWidth = scrollElement.clientWidth;
      const anchorViewportX = viewportWidth / 2;

      const currentTimestamp = getTimestampAtPlayhead(
        scrollElement.scrollLeft,
        anchorViewportX,
        originX,
        timelineWidth,
        startTimeMs,
        endTimeMs
      );

      const startScrollLeft = scrollElement.scrollLeft;
      const maxScrollLeft = Math.max(0, scrollElement.scrollWidth - scrollElement.clientWidth);

      let candidateTimestamp = currentTimestamp;

      for (let step = 0; step < MAX_SAME_PIXEL_STEPS; step += 1) {
        const nextTimestamp = getAdjacentTimingSnapTickBySteps(
          snapTicks,
          candidateTimestamp,
          direction,
          tickStepCount,
          snapClampStartMs,
          snapClampEndMs
        );

        if (nextTimestamp === candidateTimestamp) {
          break;
        }

        candidateTimestamp = nextTimestamp;

        const nextScrollLeft = getScrollLeftForTimestamp(
          candidateTimestamp,
          anchorViewportX,
          originX,
          timelineWidth,
          startTimeMs,
          endTimeMs
        );
        const clampedScrollLeft = Math.max(0, Math.min(maxScrollLeft, nextScrollLeft));

        if (Math.abs(clampedScrollLeft - startScrollLeft) >= 1) {
          scrollElement.scrollTo({ left: clampedScrollLeft });
          return true;
        }

        if (
          (direction === 1 && candidateTimestamp >= snapClampEndMs) ||
          (direction === -1 && candidateTimestamp <= snapClampStartMs)
        ) {
          break;
        }
      }

      return false;
    },
    [
      endTimeMs,
      horizontalRef,
      originX,
      resolveSnapTicks,
      scrollRef,
      startTimeMs,
      tickStepCount,
      timelineWidth,
    ]
  );

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const scrollElement = scrollRef.current;
    if (!scrollElement) {
      return;
    }

    const handleWheel = (event: WheelEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) {
        return;
      }

      if (target.closest('[data-stop-timeline-pan="true"]')) {
        return;
      }

      if (target.closest('[data-timeline-wheel-ignore="true"]')) {
        return;
      }

      if (event.ctrlKey || event.metaKey) {
        if (event.shiftKey) {
          // Both modifiers held: neither zoom nor seek. Still swallow the event so it doesn't
          // fall through to the browser/OS's native ctrl+scroll zoom.
          event.preventDefault();
          return;
        }
        if (adjustZoom && event.deltaY !== 0) {
          event.preventDefault();
          adjustZoom(event.deltaY < 0 ? 1 : -1);
        }
        return;
      }

      const direction = getWheelStepDirection(event);
      if (direction === null) {
        return;
      }

      const didSeek = seekByDirection(direction);
      if (didSeek) {
        event.preventDefault();
      }
    };

    scrollElement.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      scrollElement.removeEventListener('wheel', handleWheel);
    };
  }, [adjustZoom, enabled, scrollRef, seekByDirection]);
}
