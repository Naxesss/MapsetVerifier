import { ActionIcon, Box, Group, Paper, Select, Stack, Text, Tooltip } from '@mantine/core';
import {
  IconBell,
  IconBellOff,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconX,
} from '@tabler/icons-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import HitsoundSongStrip from './HitsoundSongStrip.tsx';
import HitsoundTimingRibbon from './HitsoundTimingRibbon.tsx';
import { DOCK_WIDTH, isEscapeForPopup } from './hitsoundWindowLayout.ts';
import HitsoundWindowRow from './HitsoundWindowRow.tsx';
import { useBeatmap } from '../../../../../context/BeatmapContext.tsx';
import { useSettings } from '../../../../../context/SettingsContext.tsx';
import { withAlpha } from '../../../../../utils/color.ts';
import { getModeAccentColor, normalizeMode } from '../../../../../utils/gameMode';
import { CardTitle } from '../../../../common/Headings.tsx';
import GameModeIcon from '../../../../icons/GameModeIcon.tsx';
import { useMetadataAnalysis } from '../../../metadata/hooks/useMetadataAnalysis.ts';
import { HITSOUND_ROW_HEIGHT, LABEL_WIDTH } from '../../constants.ts';
import {
  HitsoundCompareProvider,
  useHitsoundCompareState,
} from '../../context/HitsoundCompareContext.tsx';
import {
  TimelineControllerProvider,
  TimelineEdgesProvider,
  TimelineFullViewProvider,
  TimelinePanProvider,
  TimelineViewportProvider,
  useTimelineController,
} from '../../context/ObjectsTimelineContext.tsx';
import { getHitsoundCues, HitsoundSamplePlayer } from '../../hitsoundSamplePlayer.ts';
import { DEFAULT_HITSOUND_LAYERS } from '../../hitsoundUtils.ts';
import { useHorizontalScrollPan } from '../../hooks/useHorizontalScrollPan.ts';
import { useMeasuredTimelineEdges } from '../../hooks/useMeasuredTimelineEdges.ts';
import { usePreserveTimelineScrollOnZoom } from '../../hooks/usePreserveTimelineScrollOnZoom.ts';
import { useTimelinePlayback } from '../../hooks/useTimelinePlayback.ts';
import { useTimelineScrollTickStep } from '../../hooks/useTimelineScrollTickStep.ts';
import {
  readTimelineOverscanWindowMs,
  useTimelineViewportRange,
} from '../../hooks/useTimelineViewportRange.ts';
import { useTimelineWheelSeek } from '../../hooks/useTimelineWheelSeek.ts';
import { useTimelineZoom } from '../../hooks/useTimelineZoom.ts';
import {
  HorizontalViewProvider,
  TimelineHorizontalView,
  TimelineTrack,
  type HorizontalScroller,
} from '../../horizontalView.tsx';
import { StickyLabels, StickyLabelsProvider } from '../../stickyLabels.tsx';
import { DIFFERENCE_COLOR } from '../../timelineHitsoundLanes.ts';
import {
  buildAllRoundedEdgeTimes,
  buildTimelineSnapTicks,
  getAdjacentTimingSnapTickBySteps,
  getDifficultyKey,
  getTimelineTimeFromX,
  getTimelineX,
} from '../../timelineUtils.ts';
import { WebAudioSong } from '../../webAudioSong.ts';
import TimelineDock from '../TimelineDock.tsx';
import TimelinePlaybackGuard from '../TimelinePlaybackGuard.tsx';
import type { ObjectsOverviewDifficulty } from '../../../../../Types';
import type { HitsoundRowComparison } from '../../hitsoundComparison.ts';
import type { Playhead } from '../../playhead.ts';

const noop = () => {};

const EMPTY_TIMES: number[] = [];

/**
 * Steps through the hits that sound different, with how many there are. The swatch is the mark
 * such a hit gets in the rows.
 */
/** How tall the rows are, clipped to the view, and how wide the view's scrollbar is. */
function useScrollAreaSize(
  scrollRef: React.RefObject<HTMLDivElement | null>,
  contentRef: React.RefObject<HTMLDivElement | null>
) {
  const [size, setSize] = useState({ contentHeight: 0, scrollbarWidth: 0 });

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const content = contentRef.current;
    if (!scroller || !content) {
      return;
    }

    const measure = () => {
      const contentHeight = Math.min(content.offsetHeight, scroller.clientHeight);
      const scrollbarWidth = scroller.offsetWidth - scroller.clientWidth;
      setSize((prev) =>
        prev.contentHeight === contentHeight && prev.scrollbarWidth === scrollbarWidth
          ? prev
          : { contentHeight, scrollbarWidth }
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(content);
    return () => observer.disconnect();
  }, [contentRef, scrollRef]);

  return size;
}

function DifficultyIcon({ difficulty }: { difficulty: ObjectsOverviewDifficulty | undefined }) {
  if (!difficulty) {
    return null;
  }

  const mode = normalizeMode(difficulty.mode);
  return (
    <GameModeIcon
      mode={mode}
      size={16}
      starRating={difficulty.starRating}
      color={getModeAccentColor(mode)}
      style={{ flexShrink: 0 }}
    />
  );
}

function DifferenceStepper({
  count,
  onStep,
}: {
  count: number;
  onStep: (direction: 1 | -1) => void;
}) {
  const off = count === 0;
  return (
    <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
      <Tooltip label="Previous difference" disabled={off}>
        <ActionIcon
          variant="default"
          size="md"
          aria-label="Previous difference"
          disabled={off}
          onClick={() => onStep(-1)}
        >
          <IconChevronLeft size={16} />
        </ActionIcon>
      </Tooltip>
      <Group gap={6} wrap="nowrap" px={4} style={{ minWidth: 104, justifyContent: 'center' }}>
        <Box
          component="span"
          aria-hidden
          style={{
            width: 10,
            height: 10,
            borderRadius: 2,
            flexShrink: 0,
            background: withAlpha(DIFFERENCE_COLOR, 0.16),
            border: `1px solid ${withAlpha(DIFFERENCE_COLOR, 0.6)}`,
          }}
        />
        <Text size="xs" c={off ? 'dimmed' : undefined} style={{ whiteSpace: 'nowrap' }}>
          {count === 1 ? '1 difference' : `${count} differences`}
        </Text>
      </Group>
      <Tooltip label="Next difference" disabled={off}>
        <ActionIcon
          variant="default"
          size="md"
          aria-label="Next difference"
          disabled={off}
          onClick={() => onStep(1)}
        >
          <IconChevronRight size={16} />
        </ActionIcon>
      </Tooltip>
    </Group>
  );
}

type HitsoundWindowProps = {
  /** Told where the song is, so the Objects timeline carries on from there. */
  onClose: (playhead: Playhead) => void;
  /** Where the Objects timeline was, so the window opens at the same moment. */
  startAt?: Playhead | null;
  audioUrl?: string;
};

/**
 * The hitsound window: every difficulty's hitsounds over the whole window, compared with one of
 * them, with the song's timing sections above and the whole song below.
 *
 * It zooms on its own while open, from where the Objects timeline was, and hands its zoom back on
 * closing. Sharing it would redraw the Objects timeline hidden underneath on every zoom step too.
 */
export default function HitsoundWindow(props: HitsoundWindowProps) {
  const outer = useTimelineController();
  const setOuterZoom = outer.zoom.setZoom;
  const { zoom, setZoom, tickIntervalMs, timelineWidth, adjustZoom, formatZoomLabel } =
    useTimelineZoom(outer.scale.durationMs, outer.zoom.zoom);

  const zoomRef = useRef(zoom);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  useEffect(() => () => setOuterZoom(zoomRef.current), [setOuterZoom]);

  const zoomSlice = useMemo(
    () => ({ zoom, setZoom, tickIntervalMs, timelineWidth, adjustZoom, formatZoomLabel }),
    [adjustZoom, formatZoomLabel, setZoom, tickIntervalMs, timelineWidth, zoom]
  );
  const controller = useMemo(() => ({ ...outer, zoom: zoomSlice }), [outer, zoomSlice]);

  return (
    <TimelineControllerProvider value={controller}>
      <HitsoundWindowContent {...props} />
    </TimelineControllerProvider>
  );
}

function HitsoundWindowContent({ onClose: handOver, audioUrl, startAt }: HitsoundWindowProps) {
  const controller = useTimelineController();
  const {
    scale: { startTimeMs, endTimeMs },
    zoom: { timelineWidth, adjustZoom, tickIntervalMs },
    rows: { orderedDifficulties },
  } = controller;

  // The rows slide sideways rather than scroll: the scroll area only moves up and down. Everything
  // that moves the view sideways moves this instead.
  const [view] = useState(() => new TimelineHorizontalView());
  const horizontalRef = useMemo<React.RefObject<HorizontalScroller | null>>(
    () => ({ current: view }),
    [view]
  );
  const pan = useHorizontalScrollPan(horizontalRef);
  const { scrollRef, handleMouseDown, handleMouseMove, stopDragging, isPanningTimeline } = pan;
  useLayoutEffect(() => {
    view.setElement(scrollRef.current);
    return () => view.setElement(null);
  }, [scrollRef, view]);
  useEffect(() => () => view.dispose(), [view]);
  const edges = useMeasuredTimelineEdges(scrollRef);
  const { originX, endPaddingPx } = edges;
  const viewport = useTimelineViewportRange(scrollRef, timelineWidth, originX, horizontalRef);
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
  const contentRef = useRef<HTMLDivElement | null>(null);
  const scrollArea = useScrollAreaSize(scrollRef, contentRef);
  /** Whether a point is over the moving part, not the name column or the moment column. */
  const isOverTimeline = (clientX: number) => {
    const scroller = scrollRef.current;
    if (!scroller) {
      return false;
    }
    const { left } = scroller.getBoundingClientRect();
    return clientX >= left + LABEL_WIDTH && clientX < left + scroller.clientWidth - dockWidth;
  };
  const contentWidth = originX + timelineWidth + endPaddingPx;
  // Before the zoom keeps its place below, which reads how far the view can go.
  useLayoutEffect(() => view.setContentWidth(contentWidth), [contentWidth, view]);
  const durationMs = Math.max(1, endTimeMs - startTimeMs);

  // Wheel, zoom and playback work as in the Objects timeline.
  const { tickStep } = useTimelineScrollTickStep();
  const roundedEdgeTimes = useMemo(
    () => buildAllRoundedEdgeTimes(orderedDifficulties),
    [orderedDifficulties]
  );
  const resolveSnapTicks = useCallback(() => {
    const snapWindow = readTimelineOverscanWindowMs(
      view,
      timelineWidth,
      startTimeMs,
      endTimeMs,
      originX
    );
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
  }, [endTimeMs, orderedDifficulties, originX, roundedEdgeTimes, startTimeMs, timelineWidth, view]);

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
  // The difficulty in focus is the one heard, with the mapset's own sounds where it has them.
  const { selectedFolder } = useBeatmap();
  const { settings, setSettings } = useSettings();
  const hitsoundsMuted = settings.timelineHitsoundsMuted;
  const { data: metadata, beatmapFolderPath } = useMetadataAnalysis({
    folder: selectedFolder,
    songFolder: settings.songFolder,
  });
  // The song plays through the same audio clock as the hitsounds, so the two stay together.
  const [song] = useState(() => new WebAudioSong());
  const [samplePlayer] = useState(() => new HitsoundSamplePlayer(song));
  useEffect(
    () => () => {
      samplePlayer.dispose();
      song.dispose();
    },
    [samplePlayer, song]
  );
  useEffect(() => samplePlayer.setEnabled(!hitsoundsMuted), [hitsoundsMuted, samplePlayer]);
  // The area names that stay in sight at the left. The view tells them it moved before the frame
  // is painted, so they move in the same frame as it.
  const [stickyLabels] = useState(() => new StickyLabels());
  useLayoutEffect(() => stickyLabels.attach(view), [stickyLabels, view]);
  const mapsetSoundFiles = useMemo(
    () => (metadata?.success ? metadata.resources.hitSounds.map((sound) => sound.fileName) : []),
    [metadata]
  );
  useEffect(() => {
    samplePlayer.setSource(
      focusDifficulty ? getHitsoundCues(focusDifficulty) : [],
      beatmapFolderPath ?? null,
      mapsetSoundFiles
    );
  }, [beatmapFolderPath, focusDifficulty, mapsetSoundFiles, samplePlayer]);

  const playback = useTimelinePlayback({
    listener: samplePlayer,
    audio: song,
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

  // Read when needed rather than kept as state: it changes every frame while the song plays, and
  // state would re-render the whole window (every row) on each of them.
  const readVisibleRange = useCallback(() => {
    const scroller = view;
    const durationMs = Math.max(1, endTimeMs - startTimeMs);
    const fromX = scroller.scrollLeft + LABEL_WIDTH - originX;
    const toX = scroller.scrollLeft + scroller.clientWidth - dockWidth - originX;
    return {
      startMs: getTimelineTimeFromX(fromX, startTimeMs, durationMs, timelineWidth),
      endMs: getTimelineTimeFromX(toX, startTimeMs, durationMs, timelineWidth),
    };
  }, [dockWidth, endTimeMs, originX, startTimeMs, timelineWidth, view]);

  const scrollToTime = useCallback(
    (timeMs: number, behavior: ScrollBehavior = 'auto') => {
      const scroller = view;
      const x = originX + getTimelineX(timeMs, startTimeMs, durationMs, timelineWidth);
      const middle = LABEL_WIDTH + (scroller.clientWidth - LABEL_WIDTH - dockWidth) / 2;
      scroller.scrollTo({ left: x - middle, behavior });
    },
    [dockWidth, durationMs, originX, startTimeMs, timelineWidth, view]
  );

  // Opens at the moment the Objects timeline was at, and plays on if it was playing. Once the
  // view has its size, as before that there is no middle to put the moment in.
  const startedRef = useRef(false);
  useLayoutEffect(() => {
    if (startedRef.current || !startAt || endPaddingPx === 0) {
      return;
    }
    startedRef.current = true;
    if (audioUrl) {
      seek(startAt.timeMs);
      if (startAt.playing) {
        toggle();
      }
    } else {
      scrollToTime(startAt.timeMs);
    }
  }, [audioUrl, endPaddingPx, scrollToTime, seek, startAt, toggle]);

  // Hands the moment back on closing, so the Objects timeline carries on from where this was.
  const onClose = useCallback(() => {
    const { startMs, endMs } = readVisibleRange();
    handOver({
      timeMs: audioUrl ? getTimeMs() : (startMs + endMs) / 2,
      playing: !!audioUrl && isPlaying,
    });
  }, [audioUrl, getTimeMs, handOver, isPlaying, readVisibleRange]);

  // A picked moment that would sit under the moment column, or off screen, is brought into view.
  useEffect(() => {
    const scroller = view;
    if (selectedMomentMs === null) {
      return;
    }
    // Read from the view itself: the column may have only just opened, which the last measured
    // range does not know about yet.
    const fromX = scroller.scrollLeft + LABEL_WIDTH - originX;
    const toX = scroller.scrollLeft + scroller.clientWidth - DOCK_WIDTH - originX;
    const fromMs = getTimelineTimeFromX(fromX, startTimeMs, durationMs, timelineWidth);
    const toMs = getTimelineTimeFromX(toX, startTimeMs, durationMs, timelineWidth);
    const margin = ((toMs - fromMs) * 0.05) | 0;
    if (selectedMomentMs < fromMs + margin || selectedMomentMs > toMs - margin) {
      scrollToTime(selectedMomentMs, 'smooth');
    }
    // Only when another moment is picked, not on every scroll.
  }, [selectedMomentMs]);

  // Esc closes the window, once the moment column (which takes Esc first) is closed.
  useEffect(() => {
    // Esc in an open dropdown or dialog closes only that. Read before the dropdown handles the
    // key, as by the time the key gets here the dropdown has already closed itself.
    let forPopup = false;
    const handleKeyDownCapture = (event: KeyboardEvent) => {
      forPopup = event.key === 'Escape' && isEscapeForPopup(event.target);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !forPopup) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDownCapture, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDownCapture, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const compareOptions = useMemo(
    () =>
      orderedDifficulties.map((difficulty) => ({
        value: getDifficultyKey(difficulty),
        label: difficulty.version,
      })),
    [orderedDifficulties]
  );

  const difficultyByKey = useMemo(
    () =>
      new Map(orderedDifficulties.map((difficulty) => [getDifficultyKey(difficulty), difficulty])),
    [orderedDifficulties]
  );

  const canCompare = orderedDifficulties.length > 1;
  const differenceTimes = compare?.differenceTimes ?? EMPTY_TIMES;
  // From the picked hit, or else from the cursor, to the next or previous one that differs.
  const jumpToDifference = useCallback(
    (direction: 1 | -1) => {
      if (!compare || differenceTimes.length === 0) {
        return;
      }
      const fromMs = compare.selectedMomentMs ?? getTimeMs();
      // Wraps around at either end.
      const after = differenceTimes.find((timeMs) => timeMs > fromMs + 1);
      const before = [...differenceTimes].reverse().find((timeMs) => timeMs < fromMs - 1);
      const target =
        direction === 1
          ? (after ?? differenceTimes[0])
          : (before ?? differenceTimes[differenceTimes.length - 1]);
      compare.setSelectedMomentMs(target);
      seek(target);
    },
    [compare, differenceTimes, getTimeMs, seek]
  );
  const summary =
    orderedDifficulties.length === 1
      ? '1 difficulty'
      : `${orderedDifficulties.length} difficulties`;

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
              <Text size="xs" c="dimmed" style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
                Compare with
              </Text>
              <Select
                aria-label="Compare with"
                size="xs"
                w={210}
                leftSection={
                  <DifficultyIcon difficulty={difficultyByKey.get(compare?.compareKey ?? '')} />
                }
                renderOption={({ option, checked }) => (
                  <Group gap="xs" wrap="nowrap" style={{ flex: 1, minWidth: 0 }}>
                    <DifficultyIcon difficulty={difficultyByKey.get(option.value)} />
                    <Text size="xs" style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                      {option.label}
                    </Text>
                    {checked && <IconCheck size={14} style={{ flexShrink: 0 }} />}
                  </Group>
                )}
                data={compareOptions}
                value={compare?.compareKey ?? null}
                allowDeselect={false}
                comboboxProps={{ withinPortal: true, zIndex: 300 }}
                onChange={(value) => value && compare?.selectDifficulty(value)}
                style={{ flexShrink: 0 }}
              />
              <DifferenceStepper count={differenceTimes.length} onStep={jumpToDifference} />
            </>
          )}
          <Tooltip label="Close (Esc)">
            <ActionIcon variant="default" aria-label="Close hitsounds" onClick={onClose}>
              <IconX size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>

        {/* The ribbon, the rows and the dock join into one block, like the Objects timeline. */}
        <Stack gap={0} style={{ flex: '1 1 auto', minHeight: 0 }}>
          <HorizontalViewProvider value={view}>
            <StickyLabelsProvider value={stickyLabels}>
              <TimelineFullViewProvider value={fullView}>
                <HitsoundCompareProvider value={compare}>
                  <TimelinePanProvider value={pan}>
                    <TimelineEdgesProvider value={edges}>
                      <TimelineViewportProvider value={viewport}>
                        <Box
                          style={{
                            position: 'relative',
                            flex: '1 1 auto',
                            minHeight: 0,
                            // The names' and the dock's colour, so space left under a few rows
                            // reads as part of the same block.
                            background: 'var(--mantine-color-dark-8)',
                          }}
                        >
                          {isPlaying && (
                            // Only over the moving part: the names and the moment column stay usable.
                            <TimelinePlaybackGuard
                              adjustZoom={adjustZoom}
                              onStep={stepPlayback}
                              pan={pan}
                              verticalScrollRef={scrollRef}
                              area={{
                                left: LABEL_WIDTH,
                                right: dockWidth + scrollArea.scrollbarWidth,
                                height: scrollArea.contentHeight,
                              }}
                            />
                          )}
                          <Box
                            ref={scrollRef}
                            onMouseMove={handleMouseMove}
                            onMouseUp={stopDragging}
                            onMouseLeave={stopDragging}
                            style={{
                              position: 'absolute',
                              inset: 0,
                              // Moved by dragging, the wheel and the song strip, so no bar for it.
                              overflowX: 'hidden',
                              overflowY: 'auto',
                              userSelect: 'none',
                            }}
                          >
                            {/* Only the rows drag, not the empty space below them. */}
                            <Box
                              ref={contentRef}
                              onMouseDown={(event) => {
                                if (isOverTimeline(event.clientX)) {
                                  handleMouseDown(event);
                                }
                              }}
                              onMouseMove={(event) => {
                                // The gaps between rows belong to the columns too, not to the timeline.
                                const cursor = isPanningTimeline
                                  ? 'grabbing'
                                  : isOverTimeline(event.clientX)
                                    ? 'grab'
                                    : '';
                                if (event.currentTarget.style.cursor !== cursor) {
                                  event.currentTarget.style.cursor = cursor;
                                }
                              }}
                              style={{
                                position: 'relative',
                                cursor: isPanningTimeline ? 'grabbing' : 'grab',
                              }}
                            >
                              {audioUrl && (
                                // Slides with the rows; the player moves the line within it.
                                <Box
                                  aria-hidden
                                  style={{
                                    position: 'absolute',
                                    inset: 0,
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
                                      left: 0,
                                      width: contentWidth,
                                    }}
                                  >
                                    <Box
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
                                </Box>
                              )}
                              <HitsoundTimingRibbon
                                difficulty={focusDifficulty}
                                contentWidth={contentWidth}
                                originX={originX}
                                timelineWidth={timelineWidth}
                                startTimeMs={startTimeMs}
                                endTimeMs={endTimeMs}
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
                              {/* No gaps, so the name column runs through unbroken; the 1px
                                  gaps show the list's colour as a line between rows. */}
                              <div
                                style={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: 1,
                                  paddingBottom: 1,
                                  background: 'var(--mantine-color-dark-4)',
                                }}
                              >
                                {orderedDifficulties.map((difficulty) => (
                                  <HitsoundWindowRow
                                    key={getDifficultyKey(difficulty)}
                                    difficulty={difficulty}
                                    difficultyKey={getDifficultyKey(difficulty)}
                                    contentWidth={contentWidth}
                                  />
                                ))}
                              </div>
                            </Box>
                          </Box>
                        </Box>
                      </TimelineViewportProvider>
                    </TimelineEdgesProvider>
                  </TimelinePanProvider>
                </HitsoundCompareProvider>
              </TimelineFullViewProvider>
            </StickyLabelsProvider>
          </HorizontalViewProvider>

          <TimelineDock
            attached
            playback={audioUrl ? { isPlaying, isUnavailable, toggle, setVolume } : undefined}
            playbackExtra={
              <Tooltip label={hitsoundsMuted ? 'Play the hitsounds' : 'Mute the hitsounds'}>
                <ActionIcon
                  variant={hitsoundsMuted ? 'default' : 'subtle'}
                  color="gray"
                  aria-label="Play the hitsounds"
                  aria-pressed={!hitsoundsMuted}
                  onClick={() =>
                    setSettings((prev) => ({
                      ...prev,
                      timelineHitsoundsMuted: !prev.timelineHitsoundsMuted,
                    }))
                  }
                >
                  {hitsoundsMuted ? <IconBellOff size={16} /> : <IconBell size={16} />}
                </ActionIcon>
              </Tooltip>
            }
            strip={
              <HitsoundSongStrip
                difficulty={focusDifficulty}
                comparisons={comparisons}
                startTimeMs={startTimeMs}
                endTimeMs={endTimeMs}
                scrollRef={horizontalRef}
                readVisibleRange={readVisibleRange}
                onJump={(timeMs) => scrollToTime(timeMs)}
              />
            }
            hint={
              canCompare
                ? 'Click an object to see what each difficulty plays there'
                : 'Click an object to see which sounds it plays'
            }
          />
        </Stack>
      </Paper>
    </Box>,
    document.body
  );
}
