import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { MIN_TIMELINE_WIDTH } from '../constants.ts';
import { clampZoom, formatZoom, getTimelineIntervalMs, getZoomStep } from '../timelineUtils.ts';

export function useTimelineZoom(durationMs: number, initialZoom = 9.0) {
  const [zoom, setZoomState] = useState(initialZoom);

  const setZoom = useCallback((value: number) => {
    setZoomState(clampZoom(value));
  }, []);

  const tickIntervalMs = useMemo(() => getTimelineIntervalMs(durationMs, zoom), [durationMs, zoom]);
  const timelineWidth = useMemo(
    () => Math.max(MIN_TIMELINE_WIDTH, Math.round(durationMs * 0.02 * zoom)),
    [durationMs, zoom]
  );

  // Steps that come in during one frame (a fast wheel, a touchpad pinch) are taken together as
  // one redraw, done in that frame's own update so it shows in the very next paint.
  const pendingStepsRef = useRef<Array<-1 | 1>>([]);
  const frameRef = useRef(0);

  const adjustZoom = useCallback((direction: -1 | 1) => {
    pendingStepsRef.current.push(direction);
    if (frameRef.current) {
      return;
    }
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      const steps = pendingStepsRef.current;
      pendingStepsRef.current = [];
      flushSync(() => {
        setZoomState((value) =>
          steps.reduce((zoom, step) => clampZoom(zoom + getZoomStep(zoom) * step), value)
        );
      });
    });
  }, []);

  useEffect(
    () => () => {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    },
    []
  );

  return {
    zoom,
    setZoom,
    tickIntervalMs,
    timelineWidth,
    adjustZoom,
    formatZoomLabel: formatZoom,
  };
}
