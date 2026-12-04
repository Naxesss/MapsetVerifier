import { ActionIcon, Box, Group, Paper, Select, Stack, Switch, Text, Tooltip } from '@mantine/core';
import { IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import HitsoundSongStrip from './HitsoundSongStrip.tsx';
import HitsoundTimingRibbon from './HitsoundTimingRibbon.tsx';
import { DOCK_WIDTH, ROW_GAP } from './hitsoundWindowLayout.ts';
import HitsoundWindowRow from './HitsoundWindowRow.tsx';
import { withAlpha } from '../../../../../utils/color.ts';
import { CardTitle } from '../../../../common/Headings.tsx';
import { HITSOUND_ROW_HEIGHT, LABEL_WIDTH } from '../../constants.ts';
import {
  HitsoundCompareProvider,
  useHitsoundCompareState,
} from '../../context/HitsoundCompareContext.tsx';
import {
  TimelineEdgesProvider,
  TimelineFullViewProvider,
  TimelinePanProvider,
  TimelineViewportProvider,
  useTimelineController,
} from '../../context/ObjectsTimelineContext.tsx';
import { DEFAULT_HITSOUND_LAYERS } from '../../hitsoundUtils.ts';
import { useHorizontalScrollPan } from '../../hooks/useHorizontalScrollPan.ts';
import { useMeasuredTimelineEdges } from '../../hooks/useMeasuredTimelineEdges.ts';
import { usePreserveTimelineScrollOnZoom } from '../../hooks/usePreserveTimelineScrollOnZoom.ts';
import { useTimelineModifierKeys } from '../../hooks/useTimelineModifierKeys.ts';
import { useTimelinePlayback } from '../../hooks/useTimelinePlayback.ts';
import { useTimelineScrollTickStep } from '../../hooks/useTimelineScrollTickStep.ts';
import {
  readTimelineOverscanWindowMs,
  useTimelineViewportRange,
} from '../../hooks/useTimelineViewportRange.ts';
import { useTimelineWheelSeek } from '../../hooks/useTimelineWheelSeek.ts';
import { DIFFERENCE_COLOR } from '../../timelineHitsoundLanes.ts';
import {
  buildAllRoundedEdgeTimes,
  buildTimelineSnapTicks,
  getAdjacentTimingSnapTickBySteps,
  getDifficultyKey,
  getTimelineTimeFromX,
  getTimelineX,
} from '../../timelineUtils.ts';
import TimelinePlaybackControls from '../TimelinePlaybackControls.tsx';
import TimelinePlaybackGuard from '../TimelinePlaybackGuard.tsx';
import TimelineShortcutHints from '../TimelineShortcutHints.tsx';
import TimelineZoomControls from '../TimelineZoomControls.tsx';
import type { HitsoundRowComparison } from '../../hitsoundComparison.ts';

const NO_COMPARISON = 'nothing';
const noop = () => {};

/** The part of the timeline shown between the name columns and the moment column, in ms. */
function useVisibleTimeRange(
  scrollRef: React.RefObject<HTMLDivElement | null>,
  {
    originX,
    timelineWidth,
    startTimeMs,
    endTimeMs,
    dockWidth,
  }: {
    originX: number;
    timelineWidth: number;
    startTimeMs: number;
    endTimeMs: number;
    dockWidth: number;
  }
) {
  const [range, setRange] = useState({ startMs: startTimeMs, endMs: endTimeMs });

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) {
      return;
    }
    const durationMs = Math.max(1, endTimeMs - startTimeMs);
    let frame = 0;
    const update = () => {
      frame = 0;
      const fromX = scroller.scrollLeft + LABEL_WIDTH - originX;
      const toX = scroller.scrollLeft + scroller.clientWidth - dockWidth - originX;
      const startMs = getTimelineTimeFromX(fromX, startTimeMs, durationMs, timelineWidth);
      const endMs = getTimelineTimeFromX(toX, startTimeMs, durationMs, timelineWidth);
      setRange((current) =>
        Math.abs(current.startMs - startMs) < 0.5 && Math.abs(current.endMs - endMs) < 0.5
          ? current
          : { startMs, endMs }
      );
    };
    const schedule = () => {
      if (!frame) {
        frame = requestAnimationFrame(update);
      }
    };
    update();
    scroller.addEventListener('scroll', schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(scroller);
    return () => {
      if (frame) {
        cancelAnimationFrame(frame);
      }
      scroller.removeEventListener('scroll', schedule);
      observer.disconnect();
    };
  }, [dockWidth, endTimeMs, originX, scrollRef, startTimeMs, timelineWidth]);

  return range;
}

/**
 * The hitsound window: every difficulty's hitsounds over the whole window, compared with one of
 * them, with the song's timing sections above and the whole song below.
 */
export default function HitsoundWindow({
  onClose,
  audioUrl,
}: {
  onClose: () => void;
  audioUrl?: string;
}) {
  const controller = useTimelineController();
  const {
    scale: { startTimeMs, endTimeMs },
    zoom: { timelineWidth, adjustZoom, tickIntervalMs },
    rows: { orderedDifficulties },
  } = controller;

  const pan = useHorizontalScrollPan();
  const { scrollRef, handleMouseDown, handleMouseMove, stopDragging, isPanningTimeline } = pan;
  const edges = useMeasuredTimelineEdges(scrollRef);
  const { originX, endPaddingPx } = edges;
  const viewport = useTimelineViewportRange(scrollRef, timelineWidth, originX);
  const compare = useHitsoundCompareState(orderedDifficulties, true);

  const fullView = useMemo(
    () => ({
      viewMode: 'hitsounding' as const,
      setViewMode: noop,
      hitsoundLayers: DEFAULT_HITSOUND_LAYERS,
      setHitsoundLayers: noop,
      rowHeight: HITSOUND_ROW_HEIGHT,
    }),
    []
  );

  const shownDifficulties = useMemo(
    () =>
      orderedDifficulties.filter((difficulty) =>
        compare ? compare.isRowShown(getDifficultyKey(difficulty)) : true
      ),
    [compare, orderedDifficulties]
  );
  const focusDifficulty =
    orderedDifficulties.find((difficulty) => getDifficultyKey(difficulty) === compare?.focusKey) ??
    null;
  const comparisons = useMemo(
    () =>
      orderedDifficulties
        .map((difficulty) => compare?.getComparison(getDifficultyKey(difficulty)))
        .filter((comparison): comparison is HitsoundRowComparison => !!comparison),
    [compare, orderedDifficulties]
  );

  const selectedMomentMs = compare?.selectedMomentMs ?? null;
  const dockWidth = selectedMomentMs !== null ? DOCK_WIDTH : 0;
  const contentWidth = originX + timelineWidth + endPaddingPx;
  const durationMs = Math.max(1, endTimeMs - startTimeMs);

  // Wheel, zoom and playback work as in the Objects timeline.
  const { tickStep } = useTimelineScrollTickStep();
  const { shiftHeld, ctrlHeld } = useTimelineModifierKeys();
  const roundedEdgeTimes = useMemo(
    () => buildAllRoundedEdgeTimes(orderedDifficulties),
    [orderedDifficulties]
  );
  const resolveSnapTicks = useCallback(() => {
    const scroller = scrollRef.current;
    const snapWindow = scroller
      ? readTimelineOverscanWindowMs(scroller, timelineWidth, startTimeMs, endTimeMs, originX)
      : { windowStartMs: startTimeMs, windowEndMs: endTimeMs };
    return {
      snapTicks: buildTimelineSnapTicks(
        orderedDifficulties,
        roundedEdgeTimes,
        snapWindow.windowStartMs,
        snapWindow.windowEndMs
      ),
      snapClampStartMs: snapWindow.windowStartMs,
      snapClampEndMs: snapWindow.windowEndMs,
    };
  }, [
    endTimeMs,
    orderedDifficulties,
    originX,
    roundedEdgeTimes,
    scrollRef,
    startTimeMs,
    timelineWidth,
  ]);

  useTimelineWheelSeek({
    scrollRef,
    timelineWidth,
    startTimeMs,
    endTimeMs,
    originX,
    resolveSnapTicks,
    tickStepCount: tickStep,
    adjustZoom,
  });
  usePreserveTimelineScrollOnZoom({ scrollRef, timelineWidth, startTimeMs, endTimeMs, originX });
  const playback = useTimelinePlayback({
    audioUrl,
    scrollRef,
    timelineWidth,
    startTimeMs,
    endTimeMs,
    originX,
    endPaddingPx,
    stopPanning: stopDragging,
  });
  const { cursorRef, getTimeMs, isPlaying, isUnavailable, seek, setVolume, toggle } = playback;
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

  const visible = useVisibleTimeRange(scrollRef, {
    originX,
    timelineWidth,
    startTimeMs,
    endTimeMs,
    dockWidth,
  });

  const scrollToTime = useCallback(
    (timeMs: number, behavior: ScrollBehavior = 'auto') => {
      const scroller = scrollRef.current;
      if (!scroller) {
        return;
      }
      const x = originX + getTimelineX(timeMs, startTimeMs, durationMs, timelineWidth);
      const middle = LABEL_WIDTH + (scroller.clientWidth - LABEL_WIDTH - dockWidth) / 2;
      scroller.scrollTo({ left: x - middle, behavior });
    },
    [dockWidth, durationMs, originX, scrollRef, startTimeMs, timelineWidth]
  );

  // A picked moment that would sit under the moment column, or off screen, is brought into view.
  useEffect(() => {
    if (selectedMomentMs === null) {
      return;
    }
    const margin = ((visible.endMs - visible.startMs) * 0.05) | 0;
    if (selectedMomentMs < visible.startMs + margin || selectedMomentMs > visible.endMs - margin) {
      scrollToTime(selectedMomentMs, 'smooth');
    }
    // Only when another moment is picked, not on every scroll.
  }, [selectedMomentMs]);

  // Esc closes the window, once the moment column (which takes Esc first) is closed.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // Esc in the help window closes only that.
      const inDialog = event.target instanceof Element && event.target.closest('[role="dialog"]');
      if (event.key === 'Escape' && !event.defaultPrevented && !inDialog) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const compareOptions = useMemo(
    () => [
      { value: NO_COMPARISON, label: 'Nothing' },
      ...orderedDifficulties.map((difficulty) => ({
        value: getDifficultyKey(difficulty),
        label: difficulty.version,
      })),
    ],
    [orderedDifficulties]
  );

  const canCompare = orderedDifficulties.length > 1;
  const summary =
    orderedDifficulties.length === 1
      ? '1 difficulty'
      : shownDifficulties.length === orderedDifficulties.length
        ? `${orderedDifficulties.length} difficulties`
        : `${shownDifficulties.length} of ${orderedDifficulties.length} difficulties`;

  // Straight into the body, so the scroll area exists on the first layout pass the hooks measure.
  // Inside, it is the Objects timeline card at the size of the window.
  return createPortal(
    <Box
      role="region"
      aria-label="Hitsounds"
      p="xs"
      style={{
        position: 'fixed',
        top: 'var(--mv-top-bar-height, 0px)',
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 190,
        display: 'flex',
        background: 'var(--mantine-color-body)',
      }}
    >
      <Paper
        withBorder
        radius="md"
        p="md"
        style={{ flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column' }}
      >
        <Group align="center" gap="sm" mb="md" wrap="nowrap">
          <Group gap="xs" align="baseline" wrap="nowrap" style={{ minWidth: 0, flex: '1 1 auto' }}>
            <CardTitle truncate>Hitsounds</CardTitle>
            <Text size="xs" c="dimmed" truncate>
              {summary}
            </Text>
          </Group>
          {/* With one difficulty in this mode there is nothing to compare. */}
          {canCompare && (
            <>
              <Select
                aria-label="Compare with"
                size="xs"
                w={270}
                leftSection={
                  <Text size="xs" c="dimmed" pl={8}>
                    Compare with
                  </Text>
                }
                leftSectionWidth={96}
                data={compareOptions}
                value={compare?.compareKey ?? NO_COMPARISON}
                allowDeselect={false}
                comboboxProps={{ withinPortal: true, zIndex: 300 }}
                onChange={(value) =>
                  compare?.setCompareKey(!value || value === NO_COMPARISON ? null : value)
                }
                style={{ flexShrink: 0 }}
              />
              <Switch
                size="xs"
                checked={compare?.onlyDifferences ?? false}
                disabled={!compare?.compareKey}
                onChange={(event) => compare?.setOnlyDifferences(event.currentTarget.checked)}
                label={
                  // The swatch is the mark a hit that sounds different gets in the rows.
                  <Group gap={6} wrap="nowrap" component="span">
                    <Box
                      component="span"
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 2,
                        background: withAlpha(DIFFERENCE_COLOR, 0.16),
                        border: `1px solid ${withAlpha(DIFFERENCE_COLOR, 0.6)}`,
                      }}
                    />
                    Only differences
                  </Group>
                }
                styles={{ label: { whiteSpace: 'nowrap' } }}
                style={{ flexShrink: 0 }}
              />
            </>
          )}
          <Tooltip label="Close (Esc)">
            <ActionIcon variant="default" aria-label="Close hitsounds" onClick={onClose}>
              <IconX size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>

        <Stack gap="md" style={{ flex: '1 1 auto', minHeight: 0 }}>
          <TimelineFullViewProvider value={fullView}>
            <HitsoundCompareProvider value={compare}>
              <TimelinePanProvider value={pan}>
                <TimelineEdgesProvider value={edges}>
                  <TimelineViewportProvider value={viewport}>
                    <Box style={{ position: 'relative', flex: '1 1 auto', minHeight: 0 }}>
                      {isPlaying && (
                        <TimelinePlaybackGuard
                          adjustZoom={adjustZoom}
                          onStep={stepPlayback}
                          pan={pan}
                        />
                      )}
                      <Box
                        ref={scrollRef}
                        onMouseDown={handleMouseDown}
                        onMouseMove={handleMouseMove}
                        onMouseUp={stopDragging}
                        onMouseLeave={stopDragging}
                        style={{
                          position: 'absolute',
                          inset: 0,
                          overflow: 'auto',
                          cursor: isPanningTimeline ? 'grabbing' : 'grab',
                          userSelect: 'none',
                        }}
                      >
                        <Box
                          style={{ position: 'relative', width: contentWidth, minHeight: '100%' }}
                        >
                          {audioUrl && (
                            <Box
                              ref={cursorRef}
                              aria-hidden
                              style={{
                                position: 'absolute',
                                top: 0,
                                bottom: 0,
                                left: 0,
                                width: 2,
                                zIndex: 6,
                                background: 'var(--mantine-color-primary-3)',
                                boxShadow:
                                  '0 0 3px color-mix(in srgb, var(--mantine-color-primary-4) 40%, transparent)',
                                pointerEvents: 'none',
                                willChange: 'transform',
                              }}
                            />
                          )}
                          <HitsoundTimingRibbon
                            difficulty={focusDifficulty}
                            contentWidth={contentWidth}
                            originX={originX}
                            timelineWidth={timelineWidth}
                            startTimeMs={startTimeMs}
                            endTimeMs={endTimeMs}
                            visibleStartMs={visible.startMs}
                            visibleEndMs={visible.endMs}
                            axisIntervalMs={tickIntervalMs}
                            selectedMomentMs={selectedMomentMs}
                            onSeek={audioUrl ? seek : undefined}
                            onPlayMoment={
                              audioUrl && !isUnavailable
                                ? (timeMs) => {
                                    seek(timeMs);
                                    if (!isPlaying) {
                                      toggle();
                                    }
                                  }
                                : undefined
                            }
                            onCloseMoment={() => compare?.setSelectedMomentMs(null)}
                          />
                          <Stack gap={ROW_GAP} pt={ROW_GAP}>
                            {shownDifficulties.map((difficulty) => (
                              <HitsoundWindowRow
                                key={getDifficultyKey(difficulty)}
                                difficulty={difficulty}
                                difficultyKey={getDifficultyKey(difficulty)}
                                contentWidth={contentWidth}
                              />
                            ))}
                          </Stack>
                        </Box>
                      </Box>
                    </Box>
                  </TimelineViewportProvider>
                </TimelineEdgesProvider>
              </TimelinePanProvider>
            </HitsoundCompareProvider>
          </TimelineFullViewProvider>

          {/* Everything to move through the song sits together at the bottom: play, the whole
              song, zoom, and the shortcuts. */}
          <Stack gap={6}>
            <Group gap={0} wrap="nowrap" align="center">
              {/* The song's own controls, next to the whole song, in the name column's width. */}
              <Box w={LABEL_WIDTH} px="xs" style={{ flexShrink: 0 }}>
                {audioUrl ? (
                  <TimelinePlaybackControls
                    isPlaying={isPlaying}
                    isUnavailable={isUnavailable}
                    toggle={toggle}
                    setVolume={setVolume}
                  />
                ) : (
                  <Text size="xs" c="dimmed">
                    Whole song
                  </Text>
                )}
              </Box>
              <HitsoundSongStrip
                difficulty={focusDifficulty}
                comparisons={comparisons}
                startTimeMs={startTimeMs}
                endTimeMs={endTimeMs}
                visibleStartMs={visible.startMs}
                visibleEndMs={visible.endMs}
                onJump={(timeMs) => scrollToTime(timeMs)}
              />
              <Box pl="md" style={{ flexShrink: 0 }}>
                <TimelineZoomControls sliderWidth={140} />
              </Box>
            </Group>
            <Group gap="md" wrap="wrap" align="center" pl={LABEL_WIDTH}>
              <Text size="xs" c="dimmed">
                Click a hit to see what each difficulty plays there
              </Text>
              <TimelineShortcutHints
                zoomActive={ctrlHeld && !shiftHeld}
                scrollActive={shiftHeld && !ctrlHeld}
              />
            </Group>
          </Stack>
        </Stack>
      </Paper>
    </Box>,
    document.body
  );
}
