import { Box } from '@mantine/core';
import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { HITSOUND_WINDOW_COLORS as COLORS } from './hitsoundWindowLayout.ts';
import { getModeAccentColor, normalizeMode } from '../../../../../utils/gameMode';
import { getSamplesetColor } from '../../../../../utils/samplesets.ts';
import { getDifficultyHitsounds, type HitsoundRowComparison } from '../../hitsoundComparison.ts';
import { findSnapSectionAt, getHitsoundSnapSections } from '../../hitsoundSnap.ts';
import { NO_ADDITIONS_COLOR } from '../../timelineHitsoundLanes.ts';
import type { ObjectsOverviewDifficulty } from '../../../../../Types';
import type { HorizontalScroller } from '../../horizontalView.tsx';

const BIN_COUNT = 160;
const STRIP_HEIGHT = 34;
const BREAK_MARK_COLOR = 'var(--mantine-color-yellow-4)';
const EMPTY_COMPARISONS: HitsoundRowComparison[] = [];
const NO_PERIODS: { startTimeMs: number; endTimeMs: number }[] = [];

/**
 * The whole song in one strip: a bar per stretch, as tall as it is busy and coloured by its
 * sampleset (brighter in kiai), blue dots where a difficulty sounds different and pink where the
 * difficulty in focus has no additions. The frame is the part shown above; click or drag to move it.
 *
 * As `tone="objects"` (the Objects timeline) the bars count objects instead, in the mode's colour,
 * and the marks on top are the breaks.
 */
function HitsoundSongStrip({
  difficulty,
  comparisons = EMPTY_COMPARISONS,
  tone = 'hitsounds',
  startTimeMs,
  endTimeMs,
  scrollRef,
  readVisibleRange,
  onJump,
}: {
  difficulty: ObjectsOverviewDifficulty | null;
  comparisons?: HitsoundRowComparison[];
  tone?: 'hitsounds' | 'objects';
  startTimeMs: number;
  endTimeMs: number;
  /** The timeline above, whose moving moves the frame. */
  scrollRef: RefObject<HorizontalScroller | null>;
  readVisibleRange: () => { startMs: number; endMs: number };
  onJump: (timeMs: number) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const durationMs = Math.max(1, endTimeMs - startTimeMs);

  const bins = useMemo(() => {
    if (!difficulty) {
      return [];
    }
    const binMs = durationMs / BIN_COUNT;
    const counts = new Array<number>(BIN_COUNT).fill(0);
    const add = (timeMs: number, amount: number) => {
      const index = Math.floor((timeMs - startTimeMs) / binMs);
      if (index >= 0 && index < BIN_COUNT) {
        counts[index] += amount;
      }
    };
    if (tone === 'objects') {
      for (const object of difficulty.timelineObjects) {
        add(object.startTimeMs, 1);
      }
    } else {
      for (const moment of getDifficultyHitsounds(difficulty).moments) {
        add(moment.timeMs, 1 + (moment.hitsound?.additions.length ?? 0));
      }
    }
    const max = Math.max(1, ...counts);
    const sections = getHitsoundSnapSections(difficulty);
    const modeColor = getModeAccentColor(normalizeMode(difficulty.mode));
    return counts.map((count, index) => {
      const section = findSnapSectionAt(sections, startTimeMs + (index + 0.5) * binMs);
      return {
        index,
        count,
        level: count / max,
        color: tone === 'objects' ? modeColor : getSamplesetColor(section?.sampleset),
        kiai: section?.kiai ?? false,
      };
    });
  }, [difficulty, durationMs, startTimeMs, tone]);
  const topMarks =
    (tone === 'objects' ? difficulty?.breakPeriods : difficulty?.hitsoundGapPeriods) ?? NO_PERIODS;
  const topMarkColor = tone === 'objects' ? BREAK_MARK_COLOR : NO_ADDITIONS_COLOR;

  const differenceBins = useMemo(() => {
    const binMs = durationMs / BIN_COUNT;
    const marked = new Set<number>();
    for (const comparison of comparisons) {
      for (const timeMs of [...comparison.differenceTimes, ...comparison.extraTimes]) {
        marked.add(Math.floor((timeMs - startTimeMs) / binMs));
      }
    }
    return [...marked].filter((index) => index >= 0 && index < BIN_COUNT);
  }, [comparisons, durationMs, startTimeMs]);

  // Made once per difficulty and comparison: the strip itself renders again on every zoom step.
  const marks = useMemo(() => {
    const toPercent = (timeMs: number) =>
      `${(Math.min(Math.max(timeMs - startTimeMs, 0), durationMs) / durationMs) * 100}%`;
    return (
      <>
        {bins.map((bin) =>
          bin.count === 0 ? null : (
            <div
              key={bin.index}
              style={{
                position: 'absolute',
                left: `${(bin.index / BIN_COUNT) * 100}%`,
                width: `calc(${100 / BIN_COUNT}% - 1px)`,
                bottom: 4,
                height: Math.round(4 + 20 * Math.min(1, bin.level * (bin.kiai ? 1 : 0.8))),
                borderRadius: 1,
                background: bin.color,
                opacity: bin.kiai ? 0.9 : 0.55,
              }}
            />
          )
        )}
        {topMarks.map((gap) => (
          <div
            key={gap.startTimeMs}
            style={{
              position: 'absolute',
              left: toPercent(gap.startTimeMs),
              width: `calc(${toPercent(gap.endTimeMs)} - ${toPercent(gap.startTimeMs)})`,
              top: 0,
              height: 3,
              borderRadius: 2,
              background: topMarkColor,
              opacity: 0.7,
            }}
          />
        ))}
        {differenceBins.map((index) => (
          <div
            key={index}
            style={{
              position: 'absolute',
              left: `calc(${((index + 0.5) / BIN_COUNT) * 100}% - 2px)`,
              top: 0,
              width: 4,
              height: 4,
              borderRadius: '50%',
              background: COLORS.difference,
            }}
          />
        ))}
      </>
    );
  }, [bins, differenceBins, durationMs, startTimeMs, topMarkColor, topMarks]);

  // Moved by hand on every scroll: it follows the song each frame, which as state would re-render.
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) {
      return;
    }
    let stripWidth = 0;
    let lastWidth = '';
    let lastValue = '';
    // Only a transform changes per frame, which the compositor moves without laying anything out.
    const update = () => {
      const strip = ref.current;
      const frame = frameRef.current;
      if (!strip || !frame) {
        return;
      }
      const { startMs, endMs } = readVisibleRange();
      const toPx = (timeMs: number) =>
        (Math.min(Math.max(timeMs - startTimeMs, 0), durationMs) / durationMs) * stripWidth;
      const left = toPx(startMs) - 1;
      // Whole pixels, so the width (which needs a layout) only changes when it really does.
      const width = `${Math.round(Math.max(4, toPx(endMs) - toPx(startMs) + 3))}px`;
      frame.style.transform = `translate3d(${left}px, 0, 0)`;
      if (width !== lastWidth) {
        lastWidth = width;
        frame.style.width = width;
      }
      const value = String(Math.round(((startMs - startTimeMs) / durationMs) * 100));
      if (value !== lastValue) {
        lastValue = value;
        strip.setAttribute('aria-valuenow', value);
      }
    };
    const measure = () => {
      stripWidth = ref.current?.clientWidth ?? 0;
      update();
    };
    measure();
    scroller.addEventListener('scroll', update, { passive: true });
    // The view's own size is in `readVisibleRange`, which is new whenever it changes.
    const observer = new ResizeObserver(measure);
    if (ref.current) {
      observer.observe(ref.current);
    }
    return () => {
      scroller.removeEventListener('scroll', update);
      observer.disconnect();
    };
  });

  const jumpTo = (event: ReactPointerEvent<HTMLDivElement>) => {
    const bounds = ref.current?.getBoundingClientRect();
    if (!bounds || bounds.width <= 0) {
      return;
    }
    const fraction = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    onJump(startTimeMs + fraction * durationMs);
  };

  return (
    <Box
      ref={ref}
      role="slider"
      aria-label="Whole song"
      aria-valuemin={0}
      aria-valuemax={100}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        jumpTo(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          jumpTo(event);
        }
      }}
      style={{
        position: 'relative',
        flex: '1 1 auto',
        minWidth: 0,
        height: STRIP_HEIGHT,
        cursor: 'pointer',
        touchAction: 'none',
      }}
    >
      {marks}
      <Box
        ref={frameRef}
        style={{
          position: 'absolute',
          left: 0,
          willChange: 'transform',
          top: 0,
          height: STRIP_HEIGHT,
          boxSizing: 'border-box',
          border: '2px solid #ffffff',
          borderRadius: 3,
          pointerEvents: 'none',
        }}
      />
    </Box>
  );
}

export default memo(HitsoundSongStrip);
