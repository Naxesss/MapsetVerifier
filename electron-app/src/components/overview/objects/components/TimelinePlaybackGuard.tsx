import { Box } from '@mantine/core';
import { useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import { getWheelStepDirection } from '../hooks/useTimelineWheelSeek.ts';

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
}

/**
 * Laid over the timeline while it plays, which keeps clicks and hover cards off the moving rows.
 * Dragging still works, and moves the song along with the view. A plain scroll is left alone so
 * that it still scrolls the page.
 */
export default function TimelinePlaybackGuard({
  adjustZoom,
  onStep,
  pan,
}: TimelinePlaybackGuardProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }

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
      }
    };

    element.addEventListener('wheel', handleWheel, { passive: false });
    return () => element.removeEventListener('wheel', handleWheel);
  }, [adjustZoom, onStep]);

  return (
    <Box
      ref={ref}
      pos="absolute"
      inset={0}
      onMouseDown={pan.handleMouseDown}
      onMouseMove={pan.handleMouseMove}
      onMouseUp={pan.stopDragging}
      style={{ zIndex: 12, cursor: pan.isPanningTimeline ? 'grabbing' : 'grab' }}
    />
  );
}
