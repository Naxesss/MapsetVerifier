import {
  createSpriteStamper,
  spriteKeyOf,
  type Canvas2D,
  type SpriteStamper,
} from './canvasSprites.ts';
import { REVERSE_ARROW_ICON_SIZE, SLIDER_TICK_DOT_RADIUS } from './constants.ts';
import { getDifficultyHitsounds, type HitsoundRowComparison } from './hitsoundComparison.ts';
import { drawHitsoundSnapGrid, getHitsoundSnapSections } from './hitsoundSnap.ts';
import { type HitsoundLayerVisibility, type TimelineViewMode } from './hitsoundUtils.ts';
import { drawHitsoundLanes, HITSOUND_FOCUS_ROW_COLOR } from './timelineHitsoundLanes.ts';
import {
  drawThemedCircle,
  drawThemedHoldNote,
  drawThemedLineBody,
  drawThemedObjectMarkerEdge,
  drawThemedReverseArrow,
  drawThemedSliderEndpoint,
  drawThemedSpinnerMarker,
  drawThemedTailSquare,
} from './timelineTheme/apply.ts';
import { resolveTimelineVisualTheme } from './timelineTheme/selection.ts';
import {
  buildRoundedEdgeTimes,
  collectTimingTicks,
  findLowerBoundIndex,
  getAlignedTimelineLineX,
  getObjectBodyWidth,
  getTimelineTimeFromX,
  getTimelineX,
  type TimelineRowDrawCache,
  type TimelineTimingTick,
} from './timelineUtils.ts';
import { withAlpha } from '../../../utils/color.ts';
import type { HitsoundRowKind } from './context/HitsoundCompareContext.tsx';
import type { TimelineThemeVariant, TimelineVisualTheme } from './timelineTheme/types.ts';
import type {
  ObjectsBreakPeriod,
  ObjectsOverviewDifficulty,
  ObjectsTimelineEdge,
  ObjectsTimelineObject,
  ObjectsTimelineSample,
  ObjectsTimingSegment,
} from '../../../Types';
import type { MantineTheme } from '@mantine/core';

const SLIDER_TICK_DOT_ALPHA = 0.65;
// Visibility-check padding for markers/ticks near a tile's edge — must cover the largest radius
// a marker (slider head/tail circle, reverse arrow) is drawn at, so both neighboring tiles
// attempt to draw a boundary-straddling marker and their clips split it correctly (as already
// happens for plain hit circles in drawTimelineObject).
const MARKER_CULL_PADDING_PX = 40;
const TICK_CULL_PADDING_PX = 8;
// How far past the tile a body is still drawn. A body's round ends and outline stick out past
// where it starts and ends: cut at the tile's edge itself, one that starts or ends near that edge
// lost its round end.
const BODY_CULL_PADDING_PX = 40;

export type DrawTimelineRowOptions = {
  difficulty: ObjectsOverviewDifficulty;
  startTimeMs: number;
  endTimeMs: number;
  timelineWidth: number;
  viewportStartX: number;
  viewportWidth: number;
  height: number;
  theme: MantineTheme;
  visualThemeVariant: TimelineThemeVariant;
  viewMode?: TimelineViewMode;
  hitsoundLayers?: HitsoundLayerVisibility;
  rowDrawCache?: TimelineRowDrawCache;
  /** How this row shows in the hitsound view and what it is compared with. */
  hitsoundRow?: {
    kind: HitsoundRowKind;
    comparison: HitsoundRowComparison | null;
    referenceName: string | null;
  };
};

export function drawTimelineRow(
  ctx: CanvasRenderingContext2D,
  {
    difficulty,
    startTimeMs,
    endTimeMs,
    timelineWidth,
    viewportStartX,
    viewportWidth,
    height,
    theme,
    visualThemeVariant,
    viewMode = 'structure',
    hitsoundLayers,
    rowDrawCache,
    hitsoundRow,
  }: DrawTimelineRowOptions
) {
  const durationMs = Math.max(1, endTimeMs - startTimeMs);
  const centerY = height / 2;
  const viewportEndX = viewportStartX + viewportWidth;
  const visualTheme = resolveTimelineVisualTheme(difficulty.mode, visualThemeVariant);
  const isHitsoundView = viewMode === 'hitsounding';
  const layers = hitsoundLayers ?? {
    body: true,
    ticks: true,
    sampleset: true,
    gaps: true,
  };
  const roundedEdgeTimes =
    rowDrawCache?.roundedEdgeTimes ?? buildRoundedEdgeTimes(difficulty.timelineObjects);
  ctx.clearRect(0, 0, viewportWidth, height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, viewportWidth, height);
  ctx.clip();
  ctx.translate(-viewportStartX, 0);

  // The hitsound window sits on the darker page colour, with the row in focus a little lighter.
  const background = isHitsoundView
    ? hitsoundRow?.kind === 'lanes'
      ? HITSOUND_FOCUS_ROW_COLOR
      : theme.colors.dark[8]
    : theme.colors.dark[7];
  ctx.fillStyle = background;
  ctx.fillRect(viewportStartX, 0, viewportWidth, height);

  drawBreakPeriods(ctx, {
    breakPeriods: difficulty.breakPeriods,
    startTimeMs,
    durationMs,
    width: timelineWidth,
    visibleStartX: viewportStartX,
    visibleEndX: viewportEndX,
    height,
    theme,
  });

  if (isHitsoundView) {
    // Each section shows its own snapping, as the timing ribbon above the rows says.
    drawHitsoundSnapGrid(ctx, {
      sections: getHitsoundSnapSections(difficulty),
      startTimeMs,
      durationMs,
      width: timelineWidth,
      visibleStartX: viewportStartX,
      visibleEndX: viewportEndX,
      height,
    });
  } else
    drawTimingGrid(ctx, {
      timingSegments: difficulty.timingSegments,
      roundedEdgeTimes,
      timingTicks: rowDrawCache?.timingTicks,
      startTimeMs,
      endTimeMs,
      durationMs,
      width: timelineWidth,
      visibleStartX: viewportStartX,
      visibleEndX: viewportEndX,
      height,
    });

  if (isHitsoundView) {
    const sortedObjects = rowDrawCache?.sortedObjects ?? difficulty.timelineObjects;
    drawHitsoundLanes(ctx, {
      kind: hitsoundRow?.kind ?? 'lanes',
      hitsounds: getDifficultyHitsounds(difficulty),
      sortedObjects,
      maxObjectDurationMs:
        rowDrawCache?.maxObjectDurationMs ??
        Math.max(0, ...sortedObjects.map((object) => object.endTimeMs - object.startTimeMs)),
      sortedTickSamples: rowDrawCache?.sortedSliderTickSamples ?? [],
      gapPeriods: difficulty.hitsoundGapPeriods ?? [],
      comparison: hitsoundRow?.comparison ?? null,
      referenceName: hitsoundRow?.referenceName ?? null,
      layers,
      hasSliderSlides: difficulty.mode !== 'Catch',
      startTimeMs,
      durationMs,
      width: timelineWidth,
      visibleStartX: viewportStartX,
      visibleEndX: viewportEndX,
      background,
    });
    ctx.restore();
    return;
  }

  const sprites = createSpriteStamper(ctx);

  ctx.strokeStyle = withAlpha(theme.colors.dark[2], 0.35);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(viewportStartX, centerY);
  ctx.lineTo(viewportEndX, centerY);
  ctx.stroke();

  const { timelineObjects } = difficulty;
  const drawnMarkers = new Set<string>();
  const timelineSamples = difficulty.timelineSamples ?? [];
  const sliderTickSamples = rowDrawCache?.sortedSliderTickSamples ?? timelineSamples;

  // Draw only objects overlapping this tile's viewport instead of scanning every object in the
  // difficulty — the extra margin covers visual radius/marker overhang plus the longest
  // slider/spinner that could start just before the window and still extend into it.
  const CULL_MARGIN_PX = 96;
  const windowStartMs = getTimelineTimeFromX(
    viewportStartX - CULL_MARGIN_PX,
    startTimeMs,
    durationMs,
    timelineWidth
  );
  const windowEndMs = getTimelineTimeFromX(
    viewportEndX + CULL_MARGIN_PX,
    startTimeMs,
    durationMs,
    timelineWidth
  );

  let drawObjects: ObjectsTimelineObject[];
  let drawStartIndex: number;
  let drawEndIndexExclusive: number;

  if (rowDrawCache) {
    const { sortedObjects, maxObjectDurationMs } = rowDrawCache;
    drawObjects = sortedObjects;
    drawStartIndex = findLowerBoundIndex(
      sortedObjects,
      windowStartMs - maxObjectDurationMs,
      (object) => object.startTimeMs
    );
    drawEndIndexExclusive = findLowerBoundIndex(
      sortedObjects,
      windowEndMs + 1e-6,
      (object) => object.startTimeMs
    );
  } else {
    drawObjects = timelineObjects;
    drawStartIndex = 0;
    drawEndIndexExclusive = timelineObjects.length;
  }

  for (let index = drawEndIndexExclusive - 1; index >= drawStartIndex; index -= 1) {
    const timelineObject = drawObjects[index];
    drawTimelineObject(
      ctx,
      sprites,
      timelineObject,
      visualTheme,
      startTimeMs,
      durationMs,
      timelineWidth,
      centerY,
      viewportStartX,
      viewportEndX
    );

    if (timelineObject.objectType === 'Slider') {
      drawSliderTickDots(sprites, {
        samples: sliderTickSamples,
        startTimeMs,
        durationMs,
        timelineWidth,
        centerY,
        visibleStartX: viewportStartX,
        visibleEndX: viewportEndX,
        startTimeFilterMs: timelineObject.startTimeMs,
        endTimeFilterMs: timelineObject.endTimeMs,
      });
    }

    if (timelineObject.objectType !== 'Circle') {
      drawTimelineObjectMarkers(
        sprites,
        timelineObject,
        visualTheme,
        startTimeMs,
        durationMs,
        timelineWidth,
        centerY,
        viewportStartX,
        viewportEndX,
        drawnMarkers
      );
    }
  }

  ctx.restore();
}

function interpolateTimelineBodyTimeMs(
  timelineObject: ObjectsTimelineObject,
  x: number,
  startX: number,
  endX: number
): number {
  if (startX === endX) {
    return timelineObject.startTimeMs;
  }

  return (
    timelineObject.startTimeMs +
    ((x - startX) / (endX - startX)) * (timelineObject.endTimeMs - timelineObject.startTimeMs)
  );
}

/** Nearest slider head, reverse, or tail by horizontal distance (right-click snap). */
function getSliderSnapTimeMsAtX(
  timelineObject: ObjectsTimelineObject,
  x: number,
  startTimeMs: number,
  durationMs: number,
  timelineWidth: number
): number {
  let bestTimeMs = timelineObject.startTimeMs;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const edge of timelineObject.edges) {
    if (!isHoverableTimelineEdge(timelineObject.objectType, edge.partName)) {
      continue;
    }

    const edgeX = getTimelineX(edge.timeMs, startTimeMs, durationMs, timelineWidth);
    const distance = Math.abs(x - edgeX);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestTimeMs = edge.timeMs;
    }
  }

  if (
    timelineObject.edges.some((edge) =>
      isHoverableTimelineEdge(timelineObject.objectType, edge.partName)
    )
  ) {
    return bestTimeMs;
  }

  const startX = getTimelineX(timelineObject.startTimeMs, startTimeMs, durationMs, timelineWidth);
  const endX = getTimelineX(timelineObject.endTimeMs, startTimeMs, durationMs, timelineWidth);
  const distToStart = Math.abs(x - startX);
  const distToEnd = Math.abs(x - endX);
  return distToStart <= distToEnd ? timelineObject.startTimeMs : timelineObject.endTimeMs;
}

const OBJECT_HIT_SEARCH_PADDING_PX = 48;

function getObjectScanRange(
  objects: ObjectsTimelineObject[],
  sortedObjects: ObjectsTimelineObject[] | undefined,
  maxObjectDurationMs: number | undefined,
  x: number,
  startTimeMs: number,
  durationMs: number,
  timelineWidth: number
): { list: ObjectsTimelineObject[]; start: number; end: number } {
  if (!sortedObjects) {
    return { list: objects, start: 0, end: objects.length };
  }

  const marginMs = (OBJECT_HIT_SEARCH_PADDING_PX / Math.max(timelineWidth, 1)) * durationMs;
  const timeMs = getTimelineTimeFromX(x, startTimeMs, durationMs, timelineWidth);
  const start = findLowerBoundIndex(
    sortedObjects,
    timeMs - marginMs - (maxObjectDurationMs ?? 0),
    (object) => object.startTimeMs
  );
  const end = findLowerBoundIndex(
    sortedObjects,
    timeMs + marginMs + 1e-6,
    (object) => object.startTimeMs
  );
  return { list: sortedObjects, start, end };
}

export function getTimelineTimestampAtX({
  difficulty,
  startTimeMs,
  endTimeMs,
  timelineWidth,
  x,
  visualThemeVariant,
  sortedObjects,
  maxObjectDurationMs,
}: {
  difficulty: ObjectsOverviewDifficulty;
  startTimeMs: number;
  endTimeMs: number;
  timelineWidth: number;
  x: number;
  visualThemeVariant: TimelineThemeVariant;
  sortedObjects?: ObjectsTimelineObject[];
  maxObjectDurationMs?: number;
}): number | null {
  const durationMs = Math.max(1, endTimeMs - startTimeMs);
  const visualTheme = resolveTimelineVisualTheme(difficulty.mode, visualThemeVariant);
  let bestTimeMs: number | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  const consider = (timeMs: number, distance: number, threshold: number) => {
    if (distance > threshold) return;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestTimeMs = timeMs;
    }
  };

  const scan = getObjectScanRange(
    difficulty.timelineObjects,
    sortedObjects,
    maxObjectDurationMs,
    x,
    startTimeMs,
    durationMs,
    timelineWidth
  );

  for (let index = scan.start; index < scan.end; index += 1) {
    const timelineObject = scan.list[index];
    if (timelineObject.objectType === 'Circle') {
      const centerX = getTimelineX(
        timelineObject.startTimeMs,
        startTimeMs,
        durationMs,
        timelineWidth
      );
      const radius = visualTheme.circleRadius(timelineObject);
      consider(timelineObject.startTimeMs, Math.abs(x - centerX), radius + 4);
      continue;
    }

    const startX = getTimelineX(timelineObject.startTimeMs, startTimeMs, durationMs, timelineWidth);
    const endX = getTimelineX(timelineObject.endTimeMs, startTimeMs, durationMs, timelineWidth);
    const minX = Math.min(startX, endX);
    const maxX = Math.max(startX, endX);
    const distanceToBody =
      x >= minX && x <= maxX ? 0 : Math.min(Math.abs(x - minX), Math.abs(x - maxX));
    const bodyTimeMs =
      timelineObject.objectType === 'Slider'
        ? getSliderSnapTimeMsAtX(timelineObject, x, startTimeMs, durationMs, timelineWidth)
        : interpolateTimelineBodyTimeMs(timelineObject, x, startX, endX);
    consider(bodyTimeMs, distanceToBody, 8);

    for (const edge of timelineObject.edges) {
      const edgeX = getTimelineX(edge.timeMs, startTimeMs, durationMs, timelineWidth);
      consider(edge.timeMs, Math.abs(x - edgeX), 8);
    }
  }

  if (bestTimeMs === null) {
    return null;
  }

  return Math.max(startTimeMs, Math.min(endTimeMs, bestTimeMs));
}

export type TimelineObjectHeadHit = {
  object: ObjectsTimelineObject;
  edge: ObjectsTimelineEdge | null;
  timeMs: number;
  anchorX: number;
  partLabel: string;
  showSnapLabel: boolean;
};

function isHoverableTimelineEdge(objectType: string, partName: string) {
  const lower = partName.toLowerCase();

  if (lower.includes('head')) {
    return true;
  }

  if (objectType === 'Slider') {
    return (
      lower.includes('reverse') ||
      lower.includes('repeat') ||
      lower.includes('tail') ||
      lower.includes('end')
    );
  }

  if (objectType === 'Spinner') {
    return lower.includes('tail') || lower.includes('end');
  }

  return false;
}

function getTimelineMarkerHitThreshold(
  timelineObject: ObjectsTimelineObject,
  visualTheme: ReturnType<typeof resolveTimelineVisualTheme>
) {
  if (timelineObject.objectType === 'Spinner') {
    return visualTheme.spinnerMarkerRadius + 4;
  }

  return visualTheme.circleRadius(timelineObject) + 4;
}

function getNearestHoverableMarkerDistanceAtX(
  timelineObject: ObjectsTimelineObject,
  x: number,
  startTimeMs: number,
  durationMs: number,
  timelineWidth: number
): number {
  let nearest = Number.POSITIVE_INFINITY;

  for (const edge of timelineObject.edges) {
    if (!isHoverableTimelineEdge(timelineObject.objectType, edge.partName)) {
      continue;
    }

    const centerX = getTimelineX(edge.timeMs, startTimeMs, durationMs, timelineWidth);
    nearest = Math.min(nearest, Math.abs(x - centerX));
  }

  return nearest;
}

export function findTimelineObjectHeadAtX({
  difficulty,
  startTimeMs,
  endTimeMs,
  timelineWidth,
  x,
  visualThemeVariant,
  sortedObjects,
  maxObjectDurationMs,
}: {
  difficulty: ObjectsOverviewDifficulty;
  startTimeMs: number;
  endTimeMs: number;
  timelineWidth: number;
  x: number;
  visualThemeVariant: TimelineThemeVariant;
  sortedObjects?: ObjectsTimelineObject[];
  maxObjectDurationMs?: number;
}): TimelineObjectHeadHit | null {
  const durationMs = Math.max(1, endTimeMs - startTimeMs);
  const visualTheme = resolveTimelineVisualTheme(difficulty.mode, visualThemeVariant);
  let bestHit: TimelineObjectHeadHit | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  const consider = (
    object: ObjectsTimelineObject,
    edge: ObjectsTimelineEdge | null,
    timeMs: number,
    centerX: number,
    threshold: number,
    partLabel: string,
    showSnapLabel = true,
    hitDistance = Math.abs(x - centerX)
  ) => {
    if (hitDistance > threshold || hitDistance >= bestDistance) {
      return;
    }

    bestDistance = hitDistance;
    bestHit = { object, edge, timeMs, anchorX: centerX, partLabel, showSnapLabel };
  };

  const scan = getObjectScanRange(
    difficulty.timelineObjects,
    sortedObjects,
    maxObjectDurationMs,
    x,
    startTimeMs,
    durationMs,
    timelineWidth
  );

  for (let index = scan.start; index < scan.end; index += 1) {
    const timelineObject = scan.list[index];
    if (timelineObject.objectType === 'Circle') {
      const centerX = getTimelineX(
        timelineObject.startTimeMs,
        startTimeMs,
        durationMs,
        timelineWidth
      );
      const radius = visualTheme.circleRadius(timelineObject);
      consider(timelineObject, null, timelineObject.startTimeMs, centerX, radius + 4, 'Circle');
      continue;
    }

    for (const edge of timelineObject.edges) {
      if (!isHoverableTimelineEdge(timelineObject.objectType, edge.partName)) {
        continue;
      }

      const centerX = getTimelineX(edge.timeMs, startTimeMs, durationMs, timelineWidth);
      const threshold = getTimelineMarkerHitThreshold(timelineObject, visualTheme);
      consider(timelineObject, edge, edge.timeMs, centerX, threshold, edge.partName);
    }

    if (timelineObject.endTimeMs <= timelineObject.startTimeMs) {
      continue;
    }

    const startX = getTimelineX(timelineObject.startTimeMs, startTimeMs, durationMs, timelineWidth);
    const endX = getTimelineX(timelineObject.endTimeMs, startTimeMs, durationMs, timelineWidth);
    const minX = Math.min(startX, endX);
    const maxX = Math.max(startX, endX);
    const distanceToBody =
      x >= minX && x <= maxX ? 0 : Math.min(Math.abs(x - minX), Math.abs(x - maxX));

    if (distanceToBody > 8) {
      continue;
    }

    const markerThreshold = getTimelineMarkerHitThreshold(timelineObject, visualTheme);
    const nearestMarkerDistance = getNearestHoverableMarkerDistanceAtX(
      timelineObject,
      x,
      startTimeMs,
      durationMs,
      timelineWidth
    );
    // Inside the span, body distance is 0 and would beat every marker edge globally.
    // Inflate it when a head/repeat/tail on this object is close so markers keep priority.
    const bodyHitDistance =
      nearestMarkerDistance <= markerThreshold ? markerThreshold + 0.5 : distanceToBody;

    const bodyTimeMs = interpolateTimelineBodyTimeMs(timelineObject, x, startX, endX);
    const bodyPartLabel =
      timelineObject.objectType === 'Slider'
        ? 'Slider body'
        : timelineObject.objectType === 'Spinner'
          ? 'Spinner body'
          : 'Hold note body';

    consider(
      timelineObject,
      null,
      bodyTimeMs,
      x,
      8,
      bodyPartLabel,
      timelineObject.objectType !== 'Slider',
      bodyHitDistance
    );
  }

  return bestHit;
}

const BREAK_MINIMUM_WIDTH_PX = 12;

function drawBreakPeriods(
  ctx: CanvasRenderingContext2D,
  {
    breakPeriods,
    startTimeMs,
    durationMs,
    width,
    visibleStartX,
    visibleEndX,
    height,
    theme,
  }: {
    breakPeriods: ObjectsBreakPeriod[];
    startTimeMs: number;
    durationMs: number;
    width: number;
    visibleStartX: number;
    visibleEndX: number;
    height: number;
    theme: MantineTheme;
  }
) {
  if (breakPeriods.length === 0) return;

  const blockY = 4;
  const blockHeight = Math.max(0, height - 8);

  for (const breakPeriod of breakPeriods) {
    if (breakPeriod.endTimeMs <= breakPeriod.startTimeMs) continue;

    const startX = getTimelineX(breakPeriod.startTimeMs, startTimeMs, durationMs, width);
    const endX = getTimelineX(breakPeriod.endTimeMs, startTimeMs, durationMs, width);
    const blockWidth = Math.max(BREAK_MINIMUM_WIDTH_PX, endX - startX);
    const blockCenterX = (startX + endX) / 2;
    const blockStartX = blockCenterX - blockWidth / 2;
    const blockEndX = blockStartX + blockWidth;
    // Only the part in this tile, with a little extra so the tile's edge shows no outline.
    const drawStartX = Math.max(visibleStartX - BODY_CULL_PADDING_PX, blockStartX);
    const drawEndX = Math.min(visibleEndX + BODY_CULL_PADDING_PX, blockEndX);
    if (drawEndX <= drawStartX) continue;

    ctx.save();
    ctx.fillStyle = withAlpha(theme.colors.yellow[7], 0.08);
    ctx.fillRect(drawStartX, blockY, drawEndX - drawStartX, blockHeight);

    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = withAlpha(theme.colors.yellow[4], 0.45);
    ctx.lineWidth = 1;
    // Counted from the start of the break, so the dashes run on from one tile to the next.
    ctx.lineDashOffset = drawStartX - blockStartX;
    ctx.beginPath();
    for (const y of [blockY + 0.5, blockY + blockHeight - 0.5]) {
      ctx.moveTo(drawStartX, y);
      ctx.lineTo(drawEndX, y);
    }
    ctx.stroke();
    ctx.lineDashOffset = 0;
    ctx.beginPath();
    for (const x of [blockStartX + 0.5, blockEndX - 0.5]) {
      if (x >= drawStartX && x <= drawEndX) {
        ctx.moveTo(x, blockY);
        ctx.lineTo(x, blockY + blockHeight);
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);

    if (blockWidth >= 20) {
      drawBreakPauseIcon(ctx, blockCenterX, height / 2, theme.colors.yellow[2]);
    }

    ctx.restore();
  }
}

function drawTimingGrid(
  ctx: CanvasRenderingContext2D,
  {
    timingSegments,
    roundedEdgeTimes,
    timingTicks,
    startTimeMs,
    endTimeMs,
    durationMs,
    width,
    visibleStartX,
    visibleEndX,
    height,
  }: {
    timingSegments: ObjectsTimingSegment[];
    roundedEdgeTimes: Set<number>;
    timingTicks?: TimelineTimingTick[];
    startTimeMs: number;
    endTimeMs: number;
    durationMs: number;
    width: number;
    visibleStartX: number;
    visibleEndX: number;
    height: number;
  }
) {
  if (timingSegments.length === 0 && !timingTicks) return;

  const tileWindowStartMs = Math.max(
    startTimeMs,
    getTimelineTimeFromX(visibleStartX - TICK_CULL_PADDING_PX, startTimeMs, durationMs, width)
  );
  const tileWindowEndMs = Math.min(
    endTimeMs,
    getTimelineTimeFromX(visibleEndX + TICK_CULL_PADDING_PX, startTimeMs, durationMs, width)
  );
  const ticks =
    timingTicks ??
    collectTimingTicks(timingSegments, roundedEdgeTimes, tileWindowStartMs, tileWindowEndMs);

  const tickLines = new Map<
    string,
    { x: number; color: string; height: number; alpha: number; priority: number }
  >();
  const tickStart = findLowerBoundIndex(ticks, tileWindowStartMs - 1, (tick) => tick.timeMs);
  let tickEnd = findLowerBoundIndex(ticks, tileWindowEndMs, (tick) => tick.timeMs);
  while (tickEnd < ticks.length && ticks[tickEnd].timeMs <= tileWindowEndMs + 1) {
    tickEnd += 1;
  }

  for (let index = tickStart; index < tickEnd; index += 1) {
    const tick = ticks[index];
    const rawX = getTimelineX(tick.timeMs, startTimeMs, durationMs, width);
    if (rawX < visibleStartX - TICK_CULL_PADDING_PX || rawX > visibleEndX + TICK_CULL_PADDING_PX) {
      continue;
    }

    const x = getAlignedTimelineLineX(tick.timeMs, startTimeMs, durationMs, width);
    const key = x.toFixed(1);
    const existing = tickLines.get(key);

    if (!existing || tick.priority >= existing.priority) {
      tickLines.set(key, {
        x,
        color: tick.color,
        height: tick.height,
        alpha: tick.alpha,
        priority: tick.priority,
      });
    }
  }

  // One path per colour: the lines never cross, so this draws the same as one stroke each.
  const tickBottomY = height - 6;
  const linesByStyle = new Map<string, { x: number; height: number }[]>();
  for (const tickLine of tickLines.values()) {
    const style = withAlpha(tickLine.color, tickLine.alpha);
    let lines = linesByStyle.get(style);
    if (!lines) {
      lines = [];
      linesByStyle.set(style, lines);
    }
    lines.push(tickLine);
  }
  ctx.lineWidth = 1;
  for (const [style, lines] of linesByStyle) {
    ctx.strokeStyle = style;
    ctx.beginPath();
    for (const line of lines) {
      ctx.moveTo(line.x, tickBottomY - line.height);
      ctx.lineTo(line.x, tickBottomY);
    }
    ctx.stroke();
  }
}

function drawTimelineObject(
  ctx: CanvasRenderingContext2D,
  sprites: SpriteStamper,
  timelineObject: ObjectsTimelineObject,
  visualTheme: TimelineVisualTheme,
  startTimeMs: number,
  durationMs: number,
  width: number,
  centerY: number,
  visibleStartX: number,
  visibleEndX: number
) {
  const color = visualTheme.resolveObjectColor(timelineObject);
  const circleRadius = visualTheme.circleRadius(timelineObject);

  if (timelineObject.objectType === 'Circle') {
    const x = getTimelineX(timelineObject.startTimeMs, startTimeMs, durationMs, width);
    const outerRadius = circleRadius + 2;
    if (x < visibleStartX - outerRadius || x > visibleEndX + outerRadius) {
      return;
    }

    stampCircle(sprites, x, centerY, circleRadius, color, visualTheme);
    return;
  }

  drawObjectBody(
    ctx,
    timelineObject,
    visualTheme,
    startTimeMs,
    durationMs,
    width,
    centerY,
    visibleStartX,
    visibleEndX
  );
}

function drawTimelineObjectMarkers(
  sprites: SpriteStamper,
  timelineObject: ObjectsTimelineObject,
  visualTheme: TimelineVisualTheme,
  startTimeMs: number,
  durationMs: number,
  timelineWidth: number,
  centerY: number,
  visibleStartX: number,
  visibleEndX: number,
  drawnMarkers: Set<string>
) {
  const { edges } = timelineObject;
  // Padded like the circle check in drawTimelineObject: a marker (slider head/tail, reverse
  // arrow, spinner) is drawn as a circle up to MARKER_CULL_PADDING_PX wide, so an unpadded check
  // here would let a marker near a tile boundary be attempted by only one tile — whose clip then
  // cuts off the half that belonged to the (never-drawn-by) neighboring tile.
  for (let edgeIndex = edges.length - 1; edgeIndex >= 0; edgeIndex -= 1) {
    const edge = edges[edgeIndex];
    const rawX = getTimelineX(edge.timeMs, startTimeMs, durationMs, timelineWidth);
    if (
      rawX < visibleStartX - MARKER_CULL_PADDING_PX ||
      rawX > visibleEndX + MARKER_CULL_PADDING_PX
    )
      continue;

    const x = getAlignedTimelineLineX(edge.timeMs, startTimeMs, durationMs, timelineWidth);
    const markerKey = `${timelineObject.objectType}-${edge.partName}-${x}`;
    if (drawnMarkers.has(markerKey)) continue;

    drawnMarkers.add(markerKey);
    drawObjectMarker(sprites, timelineObject, visualTheme, edge.partName, x, centerY);
  }
}

function drawSliderTickDots(
  sprites: SpriteStamper,
  {
    samples,
    startTimeMs,
    durationMs,
    timelineWidth,
    centerY,
    visibleStartX,
    visibleEndX,
    startTimeFilterMs,
    endTimeFilterMs,
  }: {
    samples: ObjectsTimelineSample[];
    startTimeMs: number;
    durationMs: number;
    timelineWidth: number;
    centerY: number;
    visibleStartX: number;
    visibleEndX: number;
    startTimeFilterMs?: number;
    endTimeFilterMs?: number;
  }
) {
  if (samples.length === 0) {
    return;
  }

  const cullPadding = SLIDER_TICK_DOT_RADIUS + 1;
  const visibleStartMs = getTimelineTimeFromX(
    visibleStartX - cullPadding,
    startTimeMs,
    durationMs,
    timelineWidth
  );
  const visibleEndMs = getTimelineTimeFromX(
    visibleEndX + cullPadding,
    startTimeMs,
    durationMs,
    timelineWidth
  );
  let rangeStart = visibleStartMs - 1;
  let rangeEnd = visibleEndMs + 1;
  if (startTimeFilterMs != null) {
    rangeStart = Math.max(rangeStart, startTimeFilterMs - 1);
  }
  if (endTimeFilterMs != null) {
    rangeEnd = Math.min(rangeEnd, endTimeFilterMs + 1);
  }

  const startIndex = findLowerBoundIndex(samples, rangeStart, (sample) => sample.timeMs);
  let endIndexExclusive = findLowerBoundIndex(samples, rangeEnd, (sample) => sample.timeMs);
  while (endIndexExclusive < samples.length && samples[endIndexExclusive].timeMs <= rangeEnd) {
    endIndexExclusive += 1;
  }

  for (let index = startIndex; index < endIndexExclusive; index += 1) {
    const sample = samples[index];
    if (sample.source !== 'Tick' || sample.objectType !== 'Slider') {
      continue;
    }

    const x = getTimelineX(sample.timeMs, startTimeMs, durationMs, timelineWidth);
    if (x < visibleStartX - cullPadding || x > visibleEndX + cullPadding) {
      continue;
    }

    sprites.stamp('tick', x, centerY, SPRITE_HALF_SIZE_TICK, SPRITE_HALF_SIZE_TICK, drawTickDot);
  }
}

const SPRITE_HALF_SIZE_TICK = SLIDER_TICK_DOT_RADIUS + 2;

function drawTickDot(spriteCtx: Canvas2D) {
  spriteCtx.fillStyle = withAlpha('#ffffff', SLIDER_TICK_DOT_ALPHA);
  spriteCtx.beginPath();
  spriteCtx.arc(0, 0, SLIDER_TICK_DOT_RADIUS, 0, Math.PI * 2);
  spriteCtx.fill();
}

/** Room around a marker for its outline and soft edge. */
const SPRITE_MARGIN_PX = 6;

function stampCircle(
  sprites: SpriteStamper,
  x: number,
  y: number,
  radius: number,
  color: string,
  visualTheme: TimelineVisualTheme
) {
  const half = radius + SPRITE_MARGIN_PX;
  sprites.stamp(
    `circle|${spriteKeyOf(visualTheme.circle)}|${radius}|${color}`,
    x,
    y,
    half,
    half,
    (spriteCtx) => drawThemedCircle(spriteCtx, 0, 0, radius, color, visualTheme.circle)
  );
}

function drawObjectBody(
  ctx: CanvasRenderingContext2D,
  timelineObject: ObjectsTimelineObject,
  visualTheme: TimelineVisualTheme,
  startTimeMs: number,
  durationMs: number,
  width: number,
  centerY: number,
  visibleStartX: number,
  visibleEndX: number
) {
  if (timelineObject.endTimeMs <= timelineObject.startTimeMs) return;

  const startX = getTimelineX(timelineObject.startTimeMs, startTimeMs, durationMs, width);
  const endX = getTimelineX(timelineObject.endTimeMs, startTimeMs, durationMs, width);
  const bodyBounds = getObjectBodyWidth(
    startX,
    endX,
    visibleStartX - BODY_CULL_PADDING_PX,
    visibleEndX + BODY_CULL_PADDING_PX,
    timelineObject.objectType === 'Spinner' ? 12 : 8
  );
  if (!bodyBounds) return;

  const color = visualTheme.resolveObjectColor(timelineObject);

  if (timelineObject.objectType === 'Spinner') {
    drawThemedLineBody(
      ctx,
      bodyBounds.startX,
      bodyBounds.endX,
      centerY,
      color,
      visualTheme.spinnerBody
    );
    return;
  }

  if (timelineObject.objectType === 'Hold note') {
    drawThemedHoldNote(
      ctx,
      bodyBounds.startX,
      bodyBounds.endX,
      centerY,
      color,
      visualTheme.holdNote
    );
    return;
  }

  drawThemedLineBody(
    ctx,
    bodyBounds.startX,
    bodyBounds.endX,
    centerY,
    color,
    visualTheme.sliderBody
  );
}

function drawObjectMarker(
  sprites: SpriteStamper,
  timelineObject: ObjectsTimelineObject,
  visualTheme: TimelineVisualTheme,
  partName: string,
  x: number,
  centerY: number
) {
  const lowerPart = partName.toLowerCase();
  const color = visualTheme.resolveObjectColor(timelineObject);
  const isSlider = timelineObject.objectType === 'Slider';
  const circleRadius = visualTheme.circleRadius(timelineObject);
  const themeKey = spriteKeyOf(visualTheme);

  if (timelineObject.objectType === 'Spinner') {
    const radius = visualTheme.spinnerMarkerRadius;
    const half = radius + SPRITE_MARGIN_PX;
    sprites.stamp(`spinner|${themeKey}|${color}`, x, centerY, half, half, (spriteCtx) =>
      drawThemedSpinnerMarker(spriteCtx, 0, 0, color, radius, visualTheme.spinnerMarker)
    );
    return;
  }

  const half = circleRadius + SPRITE_MARGIN_PX;

  if (lowerPart.includes('reverse') || lowerPart.includes('repeat')) {
    sprites.stamp(
      `reverse|${themeKey}|${circleRadius}|${color}`,
      x,
      centerY,
      half,
      half,
      (spriteCtx) => {
        drawThemedCircle(spriteCtx, 0, 0, circleRadius, color, visualTheme.circle);
        drawThemedReverseArrow(spriteCtx, 0, 0, REVERSE_ARROW_ICON_SIZE, visualTheme.reverseArrow);
      }
    );
    return;
  }

  if (isSlider) {
    sprites.stamp(
      `endpoint|${themeKey}|${circleRadius}|${color}`,
      x,
      centerY,
      half,
      half,
      (spriteCtx) =>
        drawThemedSliderEndpoint(spriteCtx, 0, 0, circleRadius, color, visualTheme.circle)
    );
    return;
  }

  if (lowerPart.includes('tail') || lowerPart.includes('end')) {
    sprites.stamp(`tail|${themeKey}|${color}`, x, centerY, half, half, (spriteCtx) => {
      drawThemedObjectMarkerEdge(spriteCtx, color, visualTheme.objectMarker);
      drawThemedTailSquare(spriteCtx, 0, 0, visualTheme.objectMarker);
    });
    return;
  }

  stampCircle(sprites, x, centerY, circleRadius, color, visualTheme);
}

function drawBreakPauseIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  centerY: number,
  color: string
) {
  ctx.save();
  ctx.fillStyle = withAlpha(color, 0.9);
  ctx.fillRect(x - 4, centerY - 5, 2.5, 10);
  ctx.fillRect(x + 1.5, centerY - 5, 2.5, 10);
  ctx.restore();
}
