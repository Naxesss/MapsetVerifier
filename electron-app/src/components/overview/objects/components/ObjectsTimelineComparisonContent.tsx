import { DndContext } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { Paper, Stack, Text } from '@mantine/core';
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import HitsoundSongStrip from './hitsounds/HitsoundSongStrip.tsx';
import SortableTimelineDifficultyRow from './SortableTimelineDifficultyRow.tsx';
import TimelineAxisRow from './TimelineAxisRow.tsx';
import TimelineDock from './TimelineDock.tsx';
import TimelinePlaybackGuard from './TimelinePlaybackGuard.tsx';
import { LABEL_WIDTH } from '../constants.ts';
import {
  useTimelineController,
  useTimelineEdges,
  useTimelinePan,
  useTimelineScale,
} from '../context/ObjectsTimelineContext.tsx';
import { usePreserveTimelineScrollOnZoom } from '../hooks/usePreserveTimelineScrollOnZoom.ts';
import { useTimelinePlayback } from '../hooks/useTimelinePlayback.ts';
import { useTimelineScrollTickStep } from '../hooks/useTimelineScrollTickStep.ts';
import { readTimelineOverscanWindowMs } from '../hooks/useTimelineViewportRange.ts';
import { useTimelineWheelSeek } from '../hooks/useTimelineWheelSeek.ts';
import { TimelineTrack, useHorizontalView, type HorizontalScroller } from '../horizontalView.tsx';
import {
  buildAllRoundedEdgeTimes,
  buildTimelineSnapTicks,
  getAdjacentTimingSnapTickBySteps,
  getDifficultyKey,
  getTimelineTimeFromX,
  getTimelineX,
} from '../timelineUtils.ts';
import type { Playhead } from '../playhead.ts';

export type ObjectsTimelineComparisonContentProps = {
  audioUrl?: string;
  /** Set to read where the song is, for handing it to the Hitsounds window. */
  playheadRef?: React.RefObject<(() => Playhead) | null>;
  /** Where the Hitsounds window left the song, to carry on from when it closes. */
  startAt?: Playhead | null;
};

/**
 * The rows of the Objects timeline with the times above them and the song's controls below, laid
 * out and moved as in the Hitsounds window.
 */
export default function ObjectsTimelineComparisonContent({
  audioUrl,
  playheadRef,
  startAt,
}: ObjectsTimelineComparisonContentProps) {
  const controller = useTimelineController();
  const pan = useTimelinePan();
  const { scrollRef, isPanningTimeline, handleMouseDown, handleMouseMove, stopDragging } = pan;
  const { startTimeMs, endTimeMs, timelineWidth } = useTimelineScale();
  const { originX, endPaddingPx } = useTimelineEdges();
  const view = useHorizontalView();
  const horizontalRef = useMemo<React.RefObject<HorizontalScroller | null>>(
    () => ({ current: view }),
    [view]
  );

  const {
    rows: { orderedDifficulties },
    visibility: { visibilityByDifficulty },
    zoom: { adjustZoom },
    dnd,
  } = controller;

  const contentWidth = originX + timelineWidth + endPaddingPx;
  const durationMs = Math.max(1, endTimeMs - startTimeMs);
  // Before the zoom keeps its place below, which reads how far the view can go.
  useLayoutEffect(() => view?.setContentWidth(contentWidth), [contentWidth, view]);

  const { tickStep } = useTimelineScrollTickStep();

  const visibleDifficulties = useMemo(
    () =>
      orderedDifficulties.filter(
        (difficulty) => visibilityByDifficulty[getDifficultyKey(difficulty)] !== false
      ),
    [orderedDifficulties, visibilityByDifficulty]
  );

  // O(objects) — independent of scroll. Snap ticks are built from this at seek time.
  const roundedEdgeTimes = useMemo(
    () => buildAllRoundedEdgeTimes(visibleDifficulties),
    [visibleDifficulties]
  );

  const resolveSnapTicks = useCallback(() => {
    const scroller = view ?? scrollRef.current;
    const snapWindow = scroller
      ? readTimelineOverscanWindowMs(scroller, timelineWidth, startTimeMs, endTimeMs, originX)
      : { windowStartMs: startTimeMs, windowEndMs: endTimeMs };

    return {
      snapTicks: buildTimelineSnapTicks(
        visibleDifficulties,
        roundedEdgeTimes,
        snapWindow.windowStartMs,
        snapWindow.windowEndMs
      ),
      snapClampStartMs: snapWindow.windowStartMs,
      snapClampEndMs: snapWindow.windowEndMs,
    };
  }, [
    endTimeMs,
    originX,
    roundedEdgeTimes,
    scrollRef,
    startTimeMs,
    timelineWidth,
    view,
    visibleDifficulties,
  ]);

  useTimelineWheelSeek({
    scrollRef,
    horizontalRef,
    timelineWidth,
    startTimeMs,
    endTimeMs,
    originX,
    resolveSnapTicks,
    tickStepCount: tickStep,
    adjustZoom,
  });

  usePreserveTimelineScrollOnZoom({
    scrollRef: horizontalRef,
    timelineWidth,
    startTimeMs,
    endTimeMs,
    originX,
  });

  const playback = useTimelinePlayback({
    audioUrl,
    scrollRef,
    horizontalRef,
    timelineWidth,
    startTimeMs,
    endTimeMs,
    originX,
    endPaddingPx,
    stopPanning: stopDragging,
    isPanning: isPanningTimeline,
  });
  const { cursorRef, getTimeMs, isPlaying, isUnavailable, seek, setVolume, toggle } = playback;

  // Steps from the cursor rather than the view's centre, which differ near the ends of the map.
  const stepPlayback = useCallback(
    (direction: 1 | -1) => {
      const { snapTicks, snapClampStartMs, snapClampEndMs } = resolveSnapTicks();
      if (snapTicks.length > 0) {
        seek(
          getAdjacentTimingSnapTickBySteps(
            snapTicks,
            getTimeMs(),
            direction,
            tickStep,
            snapClampStartMs,
            snapClampEndMs
          )
        );
      }
    },
    [getTimeMs, resolveSnapTicks, seek, tickStep]
  );

  // Read when needed rather than kept as state: it changes every frame while the song plays.
  const readVisibleRange = useCallback(() => {
    const scroller = view;
    if (!scroller) {
      return { startMs: startTimeMs, endMs: endTimeMs };
    }
    const fromX = scroller.scrollLeft + LABEL_WIDTH - originX;
    const toX = scroller.scrollLeft + scroller.clientWidth - originX;
    return {
      startMs: getTimelineTimeFromX(fromX, startTimeMs, durationMs, timelineWidth),
      endMs: getTimelineTimeFromX(toX, startTimeMs, durationMs, timelineWidth),
    };
  }, [durationMs, endTimeMs, originX, startTimeMs, timelineWidth, view]);

  const scrollToTime = useCallback(
    (timeMs: number) => {
      const scroller = view;
      if (!scroller) {
        return;
      }
      const x = originX + getTimelineX(timeMs, startTimeMs, durationMs, timelineWidth);
      const middle = LABEL_WIDTH + (scroller.clientWidth - LABEL_WIDTH) / 2;
      scroller.scrollTo({ left: x - middle });
    },
    [durationMs, originX, startTimeMs, timelineWidth, view]
  );

  useLayoutEffect(() => {
    if (!playheadRef) {
      return;
    }
    playheadRef.current = () => {
      if (audioUrl) {
        return { timeMs: getTimeMs(), playing: isPlaying };
      }
      const { startMs, endMs } = readVisibleRange();
      return { timeMs: (startMs + endMs) / 2, playing: false };
    };
  }, [audioUrl, getTimeMs, isPlaying, playheadRef, readVisibleRange]);

  // Carries on from where the Hitsounds window left the song, once it hands it back.
  const appliedStartRef = useRef<Playhead | null>(null);
  useLayoutEffect(() => {
    if (!startAt || startAt === appliedStartRef.current) {
      return;
    }
    appliedStartRef.current = startAt;
    if (audioUrl) {
      seek(startAt.timeMs);
      if (startAt.playing && !isUnavailable) {
        toggle();
      }
    } else {
      scrollToTime(startAt.timeMs);
    }
  }, [audioUrl, isUnavailable, scrollToTime, seek, startAt, toggle]);

  /** Whether a point is over the moving part, not the name column. */
  const isOverTimeline = (clientX: number) => {
    const scroller = scrollRef.current;
    return !!scroller && clientX >= scroller.getBoundingClientRect().left + LABEL_WIDTH;
  };

  // The axis, the rows and the dock join into one block, with a thin line at each join.
  return (
    <Stack gap={0}>
      <div style={{ position: 'relative' }}>
        {isPlaying && (
          // Only over the moving part: the names stay usable.
          <TimelinePlaybackGuard
            adjustZoom={adjustZoom}
            onStep={stepPlayback}
            pan={pan}
            area={{ left: LABEL_WIDTH }}
          />
        )}
        <div
          ref={scrollRef}
          onMouseDown={(event) => {
            if (isOverTimeline(event.clientX)) {
              handleMouseDown(event);
            }
          }}
          onMouseMove={(event) => {
            handleMouseMove(event);
            // The names belong to their column, not to the timeline.
            const cursor = isPanningTimeline
              ? 'grabbing'
              : isOverTimeline(event.clientX)
                ? 'grab'
                : '';
            if (event.currentTarget.style.cursor !== cursor) {
              event.currentTarget.style.cursor = cursor;
            }
          }}
          onMouseUp={stopDragging}
          onMouseLeave={stopDragging}
          style={{
            position: 'relative',
            // Moved by dragging, the wheel and the song strip, so no bar for it. Clipped without
            // becoming a scroll area, so the times can stay at the top of the page.
            overflowX: 'clip',
            userSelect: 'none',
          }}
        >
          {audioUrl && (
            // Slides with the rows; the player moves the line within it.
            <div
              aria-hidden
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: LABEL_WIDTH,
                right: 0,
                zIndex: 6,
                overflow: 'clip',
                pointerEvents: 'none',
              }}
            >
              <TimelineTrack
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: -LABEL_WIDTH,
                  width: contentWidth,
                }}
              >
                <div
                  ref={cursorRef}
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: 0,
                    width: 2,
                    background: 'var(--mantine-color-primary-3)',
                    boxShadow:
                      '0 0 3px color-mix(in srgb, var(--mantine-color-primary-4) 40%, transparent)',
                    willChange: 'transform',
                  }}
                />
              </TimelineTrack>
            </div>
          )}
          <Stack gap={0}>
            <TimelineAxisRow
              contentWidth={contentWidth}
              onSeek={audioUrl ? seek : undefined}
              label={
                orderedDifficulties.length === 1
                  ? '1 difficulty'
                  : `${orderedDifficulties.length} difficulties`
              }
            />

            {orderedDifficulties.length === 0 && (
              <Paper p="md" radius="md" withBorder>
                <Text size="sm" c="dimmed">
                  No difficulties available for the selected mode.
                </Text>
              </Paper>
            )}

            <DndContext
              sensors={dnd.sensors}
              collisionDetection={dnd.collisionDetection}
              autoScroll={dnd.autoScroll}
              measuring={dnd.measuring}
              onDragStart={dnd.onDragStart}
              onDragEnd={dnd.onDragEnd}
              onDragCancel={dnd.onDragCancel}
            >
              <SortableContext
                items={orderedDifficulties.map(getDifficultyKey)}
                strategy={verticalListSortingStrategy}
              >
                {/* One block, so the name column runs through unbroken; the 1px gaps show the
                    block's colour as a line between rows. */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1,
                    overflow: 'clip',
                    background: 'var(--mantine-color-dark-4)',
                  }}
                >
                  {orderedDifficulties.map((difficulty) => {
                    const difficultyKey = getDifficultyKey(difficulty);
                    return (
                      <SortableTimelineDifficultyRow
                        key={difficultyKey}
                        difficulty={difficulty}
                        difficultyKey={difficultyKey}
                        isVisible={visibilityByDifficulty[difficultyKey] !== false}
                        contentWidth={contentWidth}
                        canReorder={orderedDifficulties.length > 1}
                      />
                    );
                  })}
                </div>
              </SortableContext>
            </DndContext>
          </Stack>
        </div>
      </div>

      <TimelineDock
        attached
        playback={audioUrl ? { isPlaying, isUnavailable, toggle, setVolume } : undefined}
        strip={
          <HitsoundSongStrip
            tone="objects"
            difficulty={visibleDifficulties[0] ?? orderedDifficulties[0] ?? null}
            startTimeMs={startTimeMs}
            endTimeMs={endTimeMs}
            scrollRef={horizontalRef}
            readVisibleRange={readVisibleRange}
            onJump={scrollToTime}
          />
        }
      />
    </Stack>
  );
}
