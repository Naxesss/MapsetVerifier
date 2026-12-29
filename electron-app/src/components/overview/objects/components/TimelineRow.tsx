import { useMantineTheme } from '@mantine/core';
import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import TimelineObjectContextMenu from './TimelineObjectContextMenu.tsx';
import TimelineObjectHeadHovercard from './TimelineObjectHeadHovercard.tsx';
import { useOpenOsuTimestamp } from '../../../../hooks/useOpenOsuTimestamp.ts';
import AutoResizeCanvas from '../../../common/AutoResizeCanvas.tsx';
import {
  LABEL_WIDTH,
  MAX_TIMELINE_CANVAS_TILE_WIDTH,
  TIMELINE_VIEW_MODE_TRANSITION_EASING,
  TIMELINE_VIEW_MODE_TRANSITION_MS,
} from '../constants.ts';
import { useHitsoundCompare } from '../context/HitsoundCompareContext.tsx';
import {
  useTimelineDisplay,
  useTimelineEdges,
  useTimelinePan,
  useTimelineScale,
  useTimelineViewport,
} from '../context/ObjectsTimelineContext.tsx';
import { findNearestMomentTime, getDifficultyHitsounds } from '../hitsoundComparison.ts';
import { type HitsoundLayerVisibility, type TimelineViewMode } from '../hitsoundUtils.ts';
import { useElementVisibility } from '../hooks/useElementVisibility.ts';
import { useHorizontalView } from '../horizontalView.tsx';
import {
  drawTimelineRow,
  findTimelineObjectHeadAtX,
  getTimelineTimestampAtX,
  type DrawTimelineRowOptions,
  type TimelineObjectHeadHit,
} from '../timelineDrawing.ts';
import {
  buildTimelineRowDrawCache,
  formatEditorTimestamp,
  getDifficultyKey,
  getTimelineCanvasTiles,
  getTimelineHighlightX,
  getTimelineTimeFromX,
  getTimelineX,
  type TimelineRowDrawCache,
} from '../timelineUtils.ts';
import type { ObjectsOverviewDifficulty } from '../../../../Types';
import type { TimelineThemeVariant } from '../timelineTheme/types.ts';
import type { MantineTheme } from '@mantine/core';

function sameHeadHit(current: TimelineObjectHeadHit | null, next: TimelineObjectHeadHit | null) {
  if (current === next) {
    return true;
  }
  if (!current || !next) {
    return false;
  }
  return (
    current.object === next.object &&
    current.edge === next.edge &&
    current.timeMs === next.timeMs &&
    current.anchorX === next.anchorX &&
    current.partLabel === next.partLabel &&
    current.showSnapLabel === next.showSnapLabel
  );
}

interface TimelineRowProps {
  difficulty: ObjectsOverviewDifficulty;
  height: number;
}

type TimelineCanvasTileProps = {
  tile: { startX: number; width: number };
  difficulty: ObjectsOverviewDifficulty;
  startTimeMs: number;
  endTimeMs: number;
  width: number;
  height: number;
  theme: MantineTheme;
  visualThemeVariant: TimelineThemeVariant;
  viewMode: TimelineViewMode;
  hitsoundLayers?: HitsoundLayerVisibility;
  rowDrawCache: TimelineRowDrawCache;
  hitsoundRow?: DrawTimelineRowOptions['hitsoundRow'];
};

const TimelineCanvasTile = memo(function TimelineCanvasTile({
  tile,
  difficulty,
  startTimeMs,
  endTimeMs,
  width,
  height,
  theme,
  visualThemeVariant,
  viewMode,
  hitsoundLayers,
  rowDrawCache,
  hitsoundRow,
}: TimelineCanvasTileProps) {
  const draw = useCallback(
    (ctx: CanvasRenderingContext2D) => {
      drawTimelineRow(ctx, {
        difficulty,
        startTimeMs,
        endTimeMs,
        timelineWidth: width,
        viewportStartX: tile.startX,
        viewportWidth: tile.width,
        height,
        theme,
        visualThemeVariant,
        viewMode,
        hitsoundLayers,
        rowDrawCache,
        hitsoundRow,
      });
    },
    [
      difficulty,
      endTimeMs,
      height,
      hitsoundLayers,
      hitsoundRow,
      rowDrawCache,
      startTimeMs,
      theme,
      tile.startX,
      tile.width,
      viewMode,
      visualThemeVariant,
      width,
    ]
  );

  const redrawDeps = useMemo(
    () =>
      [
        difficulty,
        endTimeMs,
        height,
        hitsoundLayers,
        hitsoundRow,
        rowDrawCache,
        startTimeMs,
        theme,
        tile.startX,
        tile.width,
        viewMode,
        visualThemeVariant,
        width,
      ] as const,
    [
      difficulty,
      endTimeMs,
      height,
      hitsoundLayers,
      hitsoundRow,
      rowDrawCache,
      startTimeMs,
      theme,
      tile.startX,
      tile.width,
      viewMode,
      visualThemeVariant,
      width,
    ]
  );

  // Read from the view, which already knows where it is after a zoom step.
  const view = useHorizontalView();
  const { originX } = useTimelineEdges();
  const isInView = useMemo(() => {
    if (!view) {
      return undefined;
    }
    return () => {
      const left = originX + tile.startX - view.scrollLeft;
      return left + tile.width > LABEL_WIDTH && left < view.clientWidth;
    };
  }, [originX, tile.startX, tile.width, view]);

  return (
    <div
      style={{
        position: 'absolute',
        left: tile.startX,
        top: 0,
        width: tile.width,
        height,
        overflow: 'hidden',
      }}
    >
      {/* Always a whole tile wide, cut to the tile's width: a canvas that changes size throws its
          picture away and makes a new one, which the last tile of every row did on each zoom step. */}
      <AutoResizeCanvas
        maxPixelRatio={1}
        deferOffscreen
        isInView={isInView}
        fixedWidth={MAX_TIMELINE_CANVAS_TILE_WIDTH}
        fixedHeight={height}
        style={{ width: MAX_TIMELINE_CANVAS_TILE_WIDTH }}
        draw={draw}
        redrawDeps={redrawDeps}
      />
    </div>
  );
});

/** A press that moves further than this is a pan, not a click on a moment. */
const MOMENT_CLICK_SLOP_PX = 4;
/** How far from a hit a click still picks it. */
const MOMENT_PICK_RADIUS_PX = 8;
/** Wide enough to frame the widest chip. */
const MOMENT_MARKER_WIDTH = 22;

function TimelineRow({ difficulty, height }: TimelineRowProps) {
  const openOsuTimestamp = useOpenOsuTimestamp();
  const theme = useMantineTheme();
  const { startTimeMs, endTimeMs, timelineWidth } = useTimelineScale();
  const { isPanningTimeline } = useTimelinePan();
  const { timelineThemeVariant, viewMode, hitsoundLayers } = useTimelineDisplay();
  const viewport = useTimelineViewport();
  const rowRef = useRef<HTMLDivElement | null>(null);
  const isRowVerticallyVisible = useElementVisibility(rowRef);
  const canvasTiles = useMemo(() => getTimelineCanvasTiles(timelineWidth), [timelineWidth]);
  const visibleCanvasTiles = useMemo(
    () =>
      canvasTiles.filter(
        (tile) => tile.startX + tile.width > viewport.startX && tile.startX < viewport.endX
      ),
    [canvasTiles, viewport.startX, viewport.endX]
  );
  const rowDrawCache = useMemo(
    () =>
      buildTimelineRowDrawCache(
        difficulty.timelineObjects,
        difficulty.timelineSamples,
        difficulty.timingSegments
      ),
    [difficulty.timelineObjects, difficulty.timelineSamples, difficulty.timingSegments]
  );
  const hitsoundCompare = useHitsoundCompare();
  const difficultyKey = getDifficultyKey(difficulty);
  // Taken apart first, so selecting a moment does not redraw every row.
  const hitsoundKind = hitsoundCompare?.getRowKind(difficultyKey) ?? 'lanes';
  const hitsoundComparison = hitsoundCompare?.getComparison(difficultyKey) ?? null;
  const referenceName = hitsoundCompare?.referenceDifficulty?.version ?? null;
  const hitsoundRow = useMemo(
    () =>
      viewMode === 'hitsounding'
        ? { kind: hitsoundKind, comparison: hitsoundComparison, referenceName }
        : undefined,
    [hitsoundComparison, hitsoundKind, referenceName, viewMode]
  );
  const selectedMomentMs =
    viewMode === 'hitsounding' ? (hitsoundCompare?.selectedMomentMs ?? null) : null;
  const referenceDifficulty = hitsoundCompare?.referenceDifficulty ?? null;
  const setSelectedMomentMs = hitsoundCompare?.setSelectedMomentMs;
  const pressRef = useRef<{ x: number; y: number } | null>(null);

  // A click that did not pan picks the hit under the cursor, here or in the compared difficulty.
  const handleMomentClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      const press = pressRef.current;
      pressRef.current = null;
      if (!setSelectedMomentMs || event.button !== 0 || !press) {
        return;
      }
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOMENT_CLICK_SLOP_PX) {
        return;
      }

      const durationMs = Math.max(1, endTimeMs - startTimeMs);
      const localX = event.clientX - event.currentTarget.getBoundingClientRect().left;
      const timeMs = getTimelineTimeFromX(localX, startTimeMs, durationMs, timelineWidth);
      const toleranceMs = (MOMENT_PICK_RADIUS_PX / timelineWidth) * durationMs;
      const candidates = [getDifficultyHitsounds(difficulty)];
      if (referenceDifficulty) {
        candidates.push(getDifficultyHitsounds(referenceDifficulty));
      }
      const picked = findNearestMomentTime(candidates, timeMs, toleranceMs);
      // Clicking the open moment again closes it.
      setSelectedMomentMs(
        picked !== null && selectedMomentMs !== null && Math.abs(picked - selectedMomentMs) < 1
          ? null
          : picked
      );
    },
    [
      difficulty,
      endTimeMs,
      referenceDifficulty,
      selectedMomentMs,
      setSelectedMomentMs,
      startTimeMs,
      timelineWidth,
    ]
  );

  const [contextMenuState, setContextMenuState] = useState<{
    localX: number;
    localY: number;
    timestampMs: number;
  } | null>(null);
  const [headHover, setHeadHover] = useState<TimelineObjectHeadHit | null>(null);

  const updateHeadHover = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (isPanningTimeline || contextMenuState) {
        setHeadHover(null);
        return;
      }

      const bounds = event.currentTarget.getBoundingClientRect();
      const localX = event.clientX - bounds.left;
      const hit = findTimelineObjectHeadAtX({
        difficulty,
        startTimeMs,
        endTimeMs,
        timelineWidth,
        x: localX,
        visualThemeVariant: timelineThemeVariant,
        sortedObjects: rowDrawCache.sortedObjects,
        maxObjectDurationMs: rowDrawCache.maxObjectDurationMs,
      });
      setHeadHover((current) => (sameHeadHit(current, hit) ? current : hit));
    },
    [
      contextMenuState,
      difficulty,
      endTimeMs,
      isPanningTimeline,
      rowDrawCache.maxObjectDurationMs,
      rowDrawCache.sortedObjects,
      startTimeMs,
      timelineThemeVariant,
      timelineWidth,
    ]
  );

  const clearHeadHover = useCallback(() => {
    setHeadHover(null);
  }, []);

  const handleContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const localX = event.clientX - bounds.left;
    const timestampMs = getTimelineTimestampAtX({
      difficulty,
      startTimeMs,
      endTimeMs,
      timelineWidth,
      x: localX,
      visualThemeVariant: timelineThemeVariant,
      sortedObjects: rowDrawCache.sortedObjects,
      maxObjectDurationMs: rowDrawCache.maxObjectDurationMs,
    });

    if (timestampMs === null) {
      setContextMenuState(null);
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    setContextMenuState({
      localX,
      localY: event.clientY - bounds.top,
      timestampMs,
    });
  };

  const copyEditorTimestamp = async () => {
    if (!contextMenuState) return;
    const timestamp = formatEditorTimestamp(contextMenuState.timestampMs);
    await navigator.clipboard.writeText(timestamp);
    setContextMenuState(null);
  };

  const goToObject = () => {
    if (!contextMenuState) return;
    const timestamp = formatEditorTimestamp(contextMenuState.timestampMs);
    void openOsuTimestamp(timestamp);
    setContextMenuState(null);
  };

  const selectedTimestampX = contextMenuState
    ? getTimelineHighlightX(
        contextMenuState.timestampMs,
        difficulty,
        startTimeMs,
        endTimeMs,
        timelineWidth
      )
    : undefined;

  return (
    <div
      ref={rowRef}
      onContextMenu={handleContextMenu}
      onMouseDown={(event) => {
        pressRef.current = { x: event.clientX, y: event.clientY };
      }}
      onClick={viewMode === 'hitsounding' ? handleMomentClick : undefined}
      onMouseMove={updateHeadHover}
      onMouseLeave={clearHeadHover}
      style={{
        position: 'relative',
        width: timelineWidth,
        height,
        overflow: 'hidden',
        transition: `height ${TIMELINE_VIEW_MODE_TRANSITION_MS}ms ${TIMELINE_VIEW_MODE_TRANSITION_EASING}`,
      }}
    >
      {isRowVerticallyVisible &&
        visibleCanvasTiles.map((tile) => (
          <TimelineCanvasTile
            key={tile.startX}
            tile={tile}
            difficulty={difficulty}
            startTimeMs={startTimeMs}
            endTimeMs={endTimeMs}
            width={timelineWidth}
            height={height}
            theme={theme}
            visualThemeVariant={timelineThemeVariant}
            viewMode={viewMode}
            hitsoundLayers={hitsoundLayers}
            rowDrawCache={rowDrawCache}
            hitsoundRow={hitsoundRow}
          />
        ))}
      {selectedMomentMs !== null && (
        <div
          aria-hidden
          style={{
            pointerEvents: 'none',
            position: 'absolute',
            left: getTimelineX(
              selectedMomentMs,
              startTimeMs,
              Math.max(1, endTimeMs - startTimeMs),
              timelineWidth
            ),
            top: 0,
            bottom: 0,
            width: MOMENT_MARKER_WIDTH,
            transform: 'translateX(-50%)',
            boxSizing: 'border-box',
            borderLeft: '2px solid rgba(255, 255, 255, 0.85)',
            borderRight: '2px solid rgba(255, 255, 255, 0.85)',
            background: 'rgba(255, 255, 255, 0.04)',
            zIndex: 7,
          }}
        />
      )}
      {contextMenuState && (
        <>
          <div
            style={{
              pointerEvents: 'none',
              position: 'absolute',
              left: selectedTimestampX ?? undefined,
              top: 0,
              bottom: 0,
              width: 0,
              transform: 'translateX(-50%)',
              borderLeft: `1px solid ${theme.colors.blue[4]}`,
              boxShadow: `0 0 0 1px ${theme.colors.blue[3]}, 0 0 12px ${theme.colors.blue[7]}`,
              zIndex: 8,
            }}
          />
          <div
            style={{
              pointerEvents: 'none',
              position: 'absolute',
              left: selectedTimestampX ?? undefined,
              top: '50%',
              width: 12,
              height: 12,
              borderRadius: '50%',
              transform: 'translate(-50%, -50%)',
              border: `2px solid ${theme.colors.blue[1]}`,
              background: theme.colors.blue[6],
              boxShadow: `0 0 0 2px ${theme.colors.blue[8]}, 0 0 14px ${theme.colors.blue[7]}`,
              zIndex: 9,
            }}
          />
        </>
      )}
      {/* Only while open: a closed menu still costs a render with every zoom step of every row. */}
      {contextMenuState && (
        <TimelineObjectContextMenu
          opened
          anchorX={contextMenuState.localX}
          anchorY={contextMenuState.localY}
          onClose={() => setContextMenuState(null)}
          onGoToTimestamp={goToObject}
          onCopyTimestamp={copyEditorTimestamp}
          goToLabel="Go to object"
          timestampLabel={formatEditorTimestamp(contextMenuState.timestampMs)}
        />
      )}
      {/* The hitsound view never shows it. */}
      {viewMode !== 'hitsounding' && (
        <TimelineObjectHeadHovercard
          difficulty={difficulty}
          hover={headHover}
          opened={headHover !== null && !isPanningTimeline && contextMenuState === null}
          anchorY={height / 2}
        />
      )}
    </div>
  );
}

export default memo(TimelineRow);
