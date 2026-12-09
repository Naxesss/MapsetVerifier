import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from 'react';
import type { HorizontalScroller } from '../horizontalView.tsx';

/** `horizontalRef` moves the view instead of the scroll area itself, when given. */
export function useHorizontalScrollPan(horizontalRef?: RefObject<HorizontalScroller | null>) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // Moves by the mouse's last step rather than from where the drag began, so a view the player
  // moved on its own during the drag (holding still while playing) is not pulled back.
  const dragState = useRef({ isDragging: false, lastX: 0 });
  const [isPanningTimeline, setIsPanningTimeline] = useState(false);

  const stopDragging = useCallback(() => {
    dragState.current.isDragging = false;
    setIsPanningTimeline(false);
  }, []);

  const handleMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    const container = scrollRef.current;
    if (!container) return;

    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-stop-timeline-pan="true"]')) {
      return;
    }

    dragState.current = { isDragging: true, lastX: event.clientX };
    setIsPanningTimeline(true);
  };

  const handleMouseMove = (event: ReactMouseEvent<HTMLDivElement>) => {
    const container = horizontalRef?.current ?? scrollRef.current;
    if (!container || !dragState.current.isDragging) return;

    const deltaX = event.clientX - dragState.current.lastX;
    if (deltaX === 0) return;
    dragState.current.lastX = event.clientX;
    container.scrollTo({ left: container.scrollLeft - deltaX });
  };

  useEffect(() => {
    if (!isPanningTimeline) {
      return;
    }

    const handleWindowMouseUp = () => {
      stopDragging();
    };

    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => {
      window.removeEventListener('mouseup', handleWindowMouseUp);
    };
  }, [isPanningTimeline, stopDragging]);

  return { scrollRef, isPanningTimeline, handleMouseDown, handleMouseMove, stopDragging };
}
