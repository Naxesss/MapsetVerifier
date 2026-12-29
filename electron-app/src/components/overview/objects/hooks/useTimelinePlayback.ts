import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { TimelinePlayer, type TimelinePlayerListener } from '../timelinePlayer.ts';
import type { HorizontalScroller } from '../horizontalView.tsx';
import type { SongAudio } from '../webAudioSong.ts';

type UseTimelinePlaybackOptions = {
  audioUrl?: string;
  scrollRef: RefObject<HTMLDivElement | null>;
  /** Where the view is, when it isn't moved by scrolling `scrollRef`. */
  horizontalRef?: RefObject<HorizontalScroller | null>;
  timelineWidth: number;
  startTimeMs: number;
  endTimeMs: number;
  originX: number;
  endPaddingPx: number;
  stopPanning: () => void;
  /** While the user drags the view: moving it then pauses the song until let go. */
  isPanning?: boolean;
  /** Plays along with the song, such as the hitsounds. */
  listener?: TimelinePlayerListener | null;
  /** Plays the song through this instead of an audio element. Read once, when first called. */
  audio?: SongAudio;
};

export type TimelinePlayback = {
  cursorRef: RefObject<HTMLDivElement | null>;
  isPlaying: boolean;
  isUnavailable: boolean;
  toggle: () => void;
  seek: (timeMs: number) => void;
  getTimeMs: () => number;
  setVolume: (percent: number) => void;
};

const NON_TEXT_INPUT_TYPES = new Set(['button', 'checkbox', 'radio', 'range']);

/**
 * Space still has to work after clicking a toggle in the timeline's header, which leaves focus on
 * an input, so only the controls that take typed text keep it to themselves.
 */
function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  if (target instanceof HTMLInputElement) {
    return !NON_TEXT_INPUT_TYPES.has(target.type) && !target.readOnly;
  }

  return target instanceof HTMLTextAreaElement || target.isContentEditable;
}

/**
 * Must be called after `usePreserveTimelineScrollOnZoom`, so that its layout effect has already run
 * when this one puts the view back on the cursor.
 */
export function useTimelinePlayback({
  audioUrl,
  scrollRef,
  horizontalRef,
  timelineWidth,
  startTimeMs,
  endTimeMs,
  originX,
  endPaddingPx,
  stopPanning,
  isPanning = false,
  listener = null,
  audio,
}: UseTimelinePlaybackOptions): TimelinePlayback {
  const cursorRef = useRef<HTMLDivElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isUnavailable, setIsUnavailable] = useState(false);
  const [player] = useState(
    () =>
      new TimelinePlayer({ onPlayingChange: setIsPlaying, onFailedChange: setIsUnavailable }, audio)
  );

  const hasCursor = !!audioUrl;

  useEffect(() => {
    player.setListener(listener);
    return () => player.setListener(null);
  }, [listener, player]);

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const cursor = cursorRef.current;
    if (!scroller || !cursor) {
      return;
    }

    player.attach(horizontalRef?.current ?? scroller, cursor);
    const resizeObserver = new ResizeObserver(() => player.setViewportWidth(scroller.clientWidth));
    resizeObserver.observe(scroller);

    return () => {
      resizeObserver.disconnect();
      player.detach();
    };
  }, [hasCursor, horizontalRef, player, scrollRef]);

  useLayoutEffect(() => {
    player.setGeometry({ timelineWidth, startTimeMs, endTimeMs, originX, endPaddingPx });
  }, [endPaddingPx, endTimeMs, hasCursor, originX, player, startTimeMs, timelineWidth]);

  // Picks the time the cursor starts at, which has to happen before the first paint.
  useLayoutEffect(() => {
    if (!audioUrl) {
      return;
    }

    player.load(audioUrl);
    return () => player.unload();
  }, [audioUrl, player]);

  const toggle = useCallback(() => {
    stopPanning();
    player.toggle();
  }, [player, stopPanning]);

  useEffect(() => player.setHolding(isPanning), [isPanning, player]);

  const seek = useCallback((timeMs: number) => player.seek(timeMs), [player]);
  const getTimeMs = useCallback(() => player.currentTimeMs, [player]);
  const setVolume = useCallback((percent: number) => player.setVolume(percent), [player]);

  useEffect(() => {
    if (!audioUrl) {
      return;
    }

    // In the capture phase, so that a focused button or radio doesn't act on the same press.
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.code !== 'Space' ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        isTypingTarget(event.target) ||
        (event.target instanceof Element && event.target.closest('[role="dialog"]'))
      ) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      if (!event.repeat) {
        toggle();
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [audioUrl, toggle]);

  return { cursorRef, isPlaying, isUnavailable, toggle, seek, getTimeMs, setVolume };
}
