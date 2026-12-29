import { getCanvasFontFamily, getSamplesetColor, getSamplesetLetter } from './hitsoundUtils.ts';
import { findLowerBoundIndex, getTimelineTimeFromX, getTimelineX } from './timelineUtils.ts';
import { withAlpha } from '../../../utils/color.ts';
import type { HitsoundRowKind } from './context/HitsoundCompareContext.tsx';
import type {
  DifficultyHitsounds,
  HitsoundMoment,
  HitsoundRowComparison,
  SameHitsoundBand,
} from './hitsoundComparison.ts';
import type { HitsoundLayerVisibility } from './hitsoundUtils.ts';
import type {
  ObjectsHitsoundGapPeriod,
  ObjectsTimelineObject,
  ObjectsTimelineSample,
} from '../../../Types';

export type HitsoundLane = 'hit' | 'W' | 'F' | 'C' | 'body';

export type HitsoundLaneLayout = {
  laneY: Record<HitsoundLane, number>;
  /** Height of one lane, and of a chip in it. */
  chipHeight: number;
  minChipWidth: number;
  maxChipWidth: number;
  withLetters: boolean;
  /** Top and bottom of the lanes, for marks and areas that cover all of them. */
  areaTop: number;
  areaBottom: number;
  /** The snap ticks under the lanes may not reach up into them. */
};

/** The difficulty in focus: every lane at full size, with the sampleset letter in each chip. */
const LANES_LAYOUT: HitsoundLaneLayout = {
  laneY: { hit: 5, W: 21, F: 37, C: 53, body: 69 },
  chipHeight: 12,
  minChipWidth: 4,
  maxChipWidth: 14,
  withLetters: true,
  areaTop: 2,
  areaBottom: 84,
};

/** Another difficulty opened next to it: the same lanes, smaller. */
const COMPACT_LAYOUT: HitsoundLaneLayout = {
  laneY: { hit: 4, W: 13, F: 22, C: 31, body: 40 },
  chipHeight: 8,
  minChipWidth: 3,
  maxChipWidth: 11,
  withLetters: false,
  areaTop: 1,
  areaBottom: 51,
};

/** A difficulty folded into one line: the same four lanes, just small enough to scan many at once. */
const LINE_LAYOUT: HitsoundLaneLayout = {
  laneY: { hit: 9, W: 14, F: 19, C: 24, body: 24 },
  chipHeight: 4,
  minChipWidth: 3,
  maxChipWidth: 10,
  withLetters: false,
  areaTop: 5,
  areaBottom: 31,
};

/**
 * Row heights that fit each layout, lanes plus the same margin above and below. A folded row is
 * as tall as a hidden row in the Objects timeline, so its name still fits on two lines.
 */
export const HITSOUND_ROW_HEIGHTS: Record<HitsoundRowKind, number> = {
  lanes: 86,
  compact: 52,
  line: 36,
};

export function getHitsoundLaneLayout(kind: HitsoundRowKind): HitsoundLaneLayout {
  return kind === 'line' ? LINE_LAYOUT : kind === 'compact' ? COMPACT_LAYOUT : LANES_LAYOUT;
}

const LANE_STRIPE_COLOR = 'rgba(255, 255, 255, 0.025)';
const SLIDER_CONNECTOR_COLOR = '#424D61';
const SPINNER_COLOR = 'rgba(226, 232, 240, 0.55)';
export const CHIP_TEXT_COLOR = '#161D28';
export const DIFFERENCE_COLOR = '#99ccff';
export const SAME_AREA_FILL = 'rgba(163, 173, 189, 0.06)';
export const SAME_AREA_BORDER = 'rgba(163, 173, 189, 0.4)';
export const SAME_AREA_TEXT = '#8695ab';
export const NO_ADDITIONS_COLOR = '#f06595';
export const NO_ADDITIONS_TEXT = '#f7a8c4';
export const BODY_ALPHA = 0.45;
/** The row in focus is a little lighter than the rest of the hitsound window. */
export const HITSOUND_FOCUS_ROW_COLOR = '#1A2230';
/** A slider tick, filling most of its lane so its sampleset colour reads at a glance. */
const TICK_RADIUS = 5;
const COMPACT_TICK_RADIUS = 4;
const CULL_MARGIN_PX = 24;

export type DrawHitsoundLanesOptions = {
  kind: HitsoundRowKind;
  hitsounds: DifficultyHitsounds;
  sortedObjects: ObjectsTimelineObject[];
  maxObjectDurationMs: number;
  sortedTickSamples: ObjectsTimelineSample[];
  gapPeriods: ObjectsHitsoundGapPeriod[];
  comparison: HitsoundRowComparison | null;
  referenceName: string | null;
  layers: HitsoundLayerVisibility;
  /** Whether the game plays slider slides and whistles; catch plays only the ticks. */
  hasSliderSlides: boolean;
  startTimeMs: number;
  durationMs: number;
  width: number;
  visibleStartX: number;
  visibleEndX: number;
  background: string;
};

function roundedRect(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, Math.min(radius, width / 2, height / 2));
}

/**
 * Draws one difficulty in the hitsound view: a lane for the hit and one per addition, each hit a
 * chip coloured by the sampleset it plays from. On a folded row, stretches that sound the same as
 * the compared difficulty become one area, so only what differs is drawn.
 */
export function drawHitsoundLanes(
  ctx: CanvasRenderingContext2D,
  {
    kind,
    hitsounds,
    sortedObjects,
    maxObjectDurationMs,
    sortedTickSamples,
    gapPeriods,
    comparison,
    layers,
    hasSliderSlides,
    startTimeMs,
    durationMs,
    width,
    visibleStartX,
    visibleEndX,
    background,
  }: DrawHitsoundLanesOptions
) {
  const layout = getHitsoundLaneLayout(kind);
  const { laneY, chipHeight } = layout;
  const toX = (timeMs: number) => getTimelineX(timeMs, startTimeMs, durationMs, width);
  const windowStartMs = getTimelineTimeFromX(
    visibleStartX - CULL_MARGIN_PX,
    startTimeMs,
    durationMs,
    width
  );
  const windowEndMs = getTimelineTimeFromX(
    visibleEndX + CULL_MARGIN_PX,
    startTimeMs,
    durationMs,
    width
  );
  const laneMid = (lane: HitsoundLane) => laneY[lane] + chipHeight / 2;
  const bodyHeight = kind === 'lanes' ? 4 : 3;
  // A folded row next to the compared one only shows where it differs: its "same" stretches
  // cover everything under them, and nothing else (lanes, bodies, empty areas) is drawn.
  const foldedComparison = kind === 'line' ? comparison : null;

  ctx.save();

  if (foldedComparison) {
    drawSameAreas(ctx, layout, foldedComparison, toX, visibleStartX, visibleEndX, background);
  }

  // Whistle and clap lanes get a faint stripe, so the lanes read as rows without labels.
  ctx.fillStyle = LANE_STRIPE_COLOR;
  for (const lane of foldedComparison ? [] : (['W', 'C'] as const)) {
    const gap = kind === 'lanes' ? 4 : 1;
    ctx.fillRect(
      visibleStartX,
      laneY[lane] - gap / 2,
      visibleEndX - visibleStartX,
      chipHeight + gap
    );
  }

  if (layers.gaps && !foldedComparison) {
    drawNoAdditionsAreas(ctx, kind, gapPeriods, toX, visibleStartX, visibleEndX);
  }

  // Slider and spinner bodies, behind the hits.
  const objectsStart = findLowerBoundIndex(
    sortedObjects,
    windowStartMs - maxObjectDurationMs,
    (object) => object.startTimeMs
  );
  for (let index = objectsStart; !foldedComparison && index < sortedObjects.length; index += 1) {
    const object = sortedObjects[index];
    if (object.startTimeMs > windowEndMs) {
      break;
    }
    if (object.endTimeMs <= object.startTimeMs || object.endTimeMs < windowStartMs) {
      continue;
    }

    const startX = toX(object.startTimeMs);
    const endX = toX(object.endTimeMs);
    if (object.objectType === 'Spinner') {
      const spinnerHeight = kind === 'line' ? 3 : 6;
      ctx.fillStyle = SPINNER_COLOR;
      roundedRect(ctx, startX, laneMid('hit') - spinnerHeight / 2, endX - startX, spinnerHeight, 3);
      ctx.fill();
      continue;
    }
    if (object.objectType !== 'Slider') {
      continue;
    }

    ctx.fillStyle = SLIDER_CONNECTOR_COLOR;
    ctx.fillRect(startX, laneMid('hit') - 1, endX - startX, 2);
    if (kind === 'line') {
      continue;
    }

    const bodySample = hitsounds.cache.bodySampleByObject.get(object);
    if (layers.body && hasSliderSlides && bodySample) {
      ctx.fillStyle = withAlpha(getSamplesetColor(bodySample.sampleset), BODY_ALPHA);
      roundedRect(ctx, startX, laneMid('body') - bodyHeight / 2, endX - startX, bodyHeight, 2);
      ctx.fill();
    }
    const whistleSampleset = hitsounds.sliderWhistleSampleset.get(object);
    if (layers.body && hasSliderSlides && whistleSampleset) {
      ctx.fillStyle = getSamplesetColor(whistleSampleset);
      roundedRect(ctx, startX, laneMid('W') - bodyHeight / 2, endX - startX, bodyHeight, 2);
      ctx.fill();
    }
  }

  if (kind !== 'line' && layers.ticks) {
    const tickRadius = kind === 'lanes' ? TICK_RADIUS : COMPACT_TICK_RADIUS;
    const ticksStart = findLowerBoundIndex(
      sortedTickSamples,
      windowStartMs,
      (sample) => sample.timeMs
    );
    for (let index = ticksStart; index < sortedTickSamples.length; index += 1) {
      const tick = sortedTickSamples[index];
      if (tick.timeMs > windowEndMs) {
        break;
      }
      ctx.beginPath();
      ctx.arc(toX(tick.timeMs), laneMid('body'), tickRadius, 0, Math.PI * 2);
      ctx.fillStyle = background;
      ctx.lineWidth = 2;
      ctx.strokeStyle = background;
      ctx.stroke();
      ctx.fillStyle = getSamplesetColor(tick.sampleset);
      ctx.fill();
    }
  }

  const { moments } = hitsounds;
  const momentsStart = Math.max(
    0,
    findLowerBoundIndex(moments, windowStartMs, (moment) => moment.timeMs) - 1
  );
  let momentsEnd = momentsStart;
  while (momentsEnd < moments.length && moments[momentsEnd].timeMs <= windowEndMs) {
    momentsEnd += 1;
  }
  momentsEnd = Math.min(moments.length, momentsEnd + 1);

  // A chip is as wide as the space to its neighbours allows, so dense streams stay apart.
  const chipWidthAt = (index: number) => {
    const x = toX(moments[index].timeMs);
    let space = layout.maxChipWidth + 2;
    if (index > 0) {
      space = Math.min(space, x - toX(moments[index - 1].timeMs));
    }
    if (index < moments.length - 1) {
      space = Math.min(space, toX(moments[index + 1].timeMs) - x);
    }
    return Math.max(layout.minChipWidth, Math.min(layout.maxChipWidth, Math.floor(space) - 2));
  };

  if (comparison) {
    const differenceTimes = new Set(comparison.differenceTimes);
    ctx.lineWidth = 1;
    for (let index = momentsStart; index < momentsEnd; index += 1) {
      const moment = moments[index];
      if (!differenceTimes.has(moment.timeMs)) {
        continue;
      }
      const chipWidth = chipWidthAt(index);
      const x = toX(moment.timeMs) - chipWidth / 2 - 4;
      roundedRect(ctx, x, layout.areaTop, chipWidth + 8, layout.areaBottom - layout.areaTop, 4);
      ctx.fillStyle = withAlpha(DIFFERENCE_COLOR, 0.16);
      ctx.fill();
      ctx.strokeStyle = withAlpha(DIFFERENCE_COLOR, 0.6);
      ctx.stroke();
    }
  }

  const isHidden = foldedComparison
    ? createSameBandLookup(foldedComparison.sameBands)
    : () => false;
  for (let index = momentsStart; index < momentsEnd; index += 1) {
    if (isHidden(moments[index].timeMs)) {
      continue;
    }
    drawMomentChips(
      ctx,
      layout,
      moments[index],
      toX(moments[index].timeMs),
      chipWidthAt(index),
      background
    );
  }

  ctx.restore();
}

function drawMomentChips(
  ctx: CanvasRenderingContext2D,
  layout: HitsoundLaneLayout,
  moment: HitsoundMoment,
  x: number,
  chipWidth: number,
  background: string
) {
  const { laneY, chipHeight } = layout;
  const hitsound = moment.hitsound;
  const chips: { lane: HitsoundLane; sampleset: string | null }[] = [
    { lane: 'hit', sampleset: hitsound?.hitnormalSampleset ?? null },
    ...(hitsound?.additions ?? []).map((addition) => ({
      lane: addition.letter as HitsoundLane,
      sampleset: addition.sampleset,
    })),
  ];

  const withLetter = layout.withLetters && chipWidth >= 9;
  const fontSize = chipWidth >= 12 ? 9 : 7;
  const radius = layout.withLetters ? 3 : 1;
  const left = Math.round(x - chipWidth / 2);

  for (const chip of chips) {
    const sprite = getChipSprite(
      chipWidth,
      chipHeight,
      radius,
      chip.sampleset ? getSamplesetColor(chip.sampleset) : withAlpha('#ffffff', 0.35),
      withLetter && chip.sampleset ? getSamplesetLetter(chip.sampleset) : '',
      fontSize,
      background
    );
    ctx.drawImage(sprite, left - CHIP_OUTLINE_PX, laneY[chip.lane] - CHIP_OUTLINE_PX);
  }
}

/** The ring of background colour around a chip, so chips that touch stay apart. */
const CHIP_OUTLINE_PX = 1;
const MAX_CHIP_SPRITES = 400;
const chipSprites = new Map<string, CanvasImageSource>();

/**
 * A chip drawn once and stamped wherever it is needed: drawing every chip's shapes and letter
 * again took most of the time a zoom step spends redrawing the rows.
 */
function getChipSprite(
  chipWidth: number,
  chipHeight: number,
  radius: number,
  fill: string,
  letter: string,
  fontSize: number,
  background: string
) {
  // A letter drawn before the font has loaded would stay in the fallback font.
  const fontsReady = typeof document === 'undefined' || document.fonts?.status !== 'loading';
  const key = `${chipWidth}|${chipHeight}|${radius}|${fill}|${letter}|${fontSize}|${background}|${fontsReady}`;
  const cached = chipSprites.get(key);
  if (cached) {
    return cached;
  }

  // Made into an ImageBitmap, which the graphics card keeps: stamping from a small canvas sent
  // its pixels over again for every chip.
  const sprite = new OffscreenCanvas(
    chipWidth + CHIP_OUTLINE_PX * 2,
    chipHeight + CHIP_OUTLINE_PX * 2
  );
  const spriteCtx = sprite.getContext('2d');
  if (spriteCtx) {
    roundedRect(spriteCtx, 0, 0, sprite.width, sprite.height, radius + 1);
    spriteCtx.fillStyle = background;
    spriteCtx.fill();
    roundedRect(spriteCtx, CHIP_OUTLINE_PX, CHIP_OUTLINE_PX, chipWidth, chipHeight, radius);
    spriteCtx.fillStyle = fill;
    spriteCtx.fill();
    if (letter) {
      spriteCtx.font = `800 ${fontSize}px ${getCanvasFontFamily()}`;
      spriteCtx.textAlign = 'center';
      spriteCtx.textBaseline = 'middle';
      spriteCtx.fillStyle = CHIP_TEXT_COLOR;
      spriteCtx.fillText(
        letter,
        CHIP_OUTLINE_PX + chipWidth / 2,
        CHIP_OUTLINE_PX + chipHeight / 2 + 0.5
      );
    }
  }

  if (chipSprites.size >= MAX_CHIP_SPRITES) {
    for (const old of chipSprites.values()) {
      if (old instanceof ImageBitmap) {
        old.close();
      }
    }
    chipSprites.clear();
  }
  const bitmap = sprite.transferToImageBitmap();
  chipSprites.set(key, bitmap);
  return bitmap;
}

/** Top and bottom of a "no additions" area: over the addition lanes only, as the hits still play. */
function getNoAdditionsBounds(kind: HitsoundRowKind) {
  const layout = getHitsoundLaneLayout(kind);
  return {
    top: layout.laneY.W - (kind === 'line' ? 1 : 3),
    bottom: layout.laneY.C + layout.chipHeight + (kind === 'line' ? 1 : 3),
  };
}

/** Where a "same" area starts and ends: short of a hit that differs, past the outer hits otherwise. */
function getSameAreaX(
  layout: HitsoundLaneLayout,
  band: SameHitsoundBand,
  toX: (timeMs: number) => number
) {
  const insidePad = layout.maxChipWidth / 2 + 6;
  const outsidePad = layout.maxChipWidth / 2 + 3;
  return {
    startX: toX(band.startTimeMs) + (band.startsAtBreak ? insidePad : -outsidePad),
    endX: toX(band.endTimeMs) - (band.endsAtBreak ? insidePad : -outsidePad),
  };
}

function drawNoAdditionsAreas(
  ctx: CanvasRenderingContext2D,
  kind: HitsoundRowKind,
  gapPeriods: ObjectsHitsoundGapPeriod[],
  toX: (timeMs: number) => number,
  visibleStartX: number,
  visibleEndX: number
) {
  const { top, bottom } = getNoAdditionsBounds(kind);

  for (const gap of gapPeriods) {
    const startX = toX(gap.startTimeMs);
    const endX = toX(gap.endTimeMs);
    if (endX < visibleStartX || startX > visibleEndX || endX - startX < 2) {
      continue;
    }

    roundedRect(ctx, startX, top, endX - startX, bottom - top, 3);
    ctx.fillStyle = withAlpha(NO_ADDITIONS_COLOR, 0.1);
    ctx.fill();
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = withAlpha(NO_ADDITIONS_COLOR, 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** Whether a hit lies inside a "same" stretch (moments come in order, so the lookup walks along). */
function createSameBandLookup(bands: SameHitsoundBand[]) {
  let bandIndex = 0;
  return (timeMs: number) => {
    while (bandIndex < bands.length && bands[bandIndex].endTimeMs < timeMs) {
      bandIndex += 1;
    }
    const band = bands[bandIndex];
    if (!band || timeMs < band.startTimeMs) {
      return false;
    }
    // A hit that differs ends the stretch and stays in sight; the others are covered.
    if (timeMs === band.startTimeMs) {
      return !band.startsAtBreak;
    }
    if (timeMs === band.endTimeMs) {
      return !band.endsAtBreak;
    }
    return true;
  };
}

/** Inset of a "same" block from the row's top and bottom, as a break's in the Objects timeline. */
const SAME_BLOCK_INSET_PX = 4;

/**
 * The stretches that sound the same as the compared difficulty, drawn like a break: a faint
 * block with a dashed outline. The whole height under it is cleared first, so the grid and
 * anything else there stays out of sight.
 */
function drawSameAreas(
  ctx: CanvasRenderingContext2D,
  layout: HitsoundLaneLayout,
  comparison: HitsoundRowComparison,
  toX: (timeMs: number) => number,
  visibleStartX: number,
  visibleEndX: number,
  background: string
) {
  const rowHeight = HITSOUND_ROW_HEIGHTS.line;
  const blockHeight = rowHeight - SAME_BLOCK_INSET_PX * 2;
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 4]);
  for (const band of comparison.sameBands) {
    const { startX, endX } = getSameAreaX(layout, band, toX);
    const width = endX - startX;
    if (width <= 0 || endX < visibleStartX || startX > visibleEndX) {
      continue;
    }
    ctx.fillStyle = background;
    ctx.fillRect(startX, 0, width, rowHeight);
    ctx.fillStyle = SAME_AREA_FILL;
    ctx.fillRect(startX, SAME_BLOCK_INSET_PX, width, blockHeight);
    ctx.strokeStyle = SAME_AREA_BORDER;
    ctx.strokeRect(
      startX + 0.5,
      SAME_BLOCK_INSET_PX + 0.5,
      Math.max(0, width - 1),
      Math.max(0, blockHeight - 1)
    );
  }
  ctx.setLineDash([]);
}

export type HitsoundAreaLabel = {
  key: string;
  text: string;
  tone: 'same' | 'gap';
  left: number;
  width: number;
  top: number;
  height: number;
};

/**
 * The names of the areas a row draws ("Same", "No additions"), placed over them. They are laid
 * out on the page rather than drawn, so the name can stay in view while its area scrolls past.
 */
export function getHitsoundAreaLabels({
  kind,
  comparison,
  gapPeriods,
  showGaps,
  toX,
  visibleStartX,
  visibleEndX,
}: {
  kind: HitsoundRowKind;
  comparison: HitsoundRowComparison | null;
  gapPeriods: ObjectsHitsoundGapPeriod[];
  showGaps: boolean;
  toX: (timeMs: number) => number;
  visibleStartX: number;
  visibleEndX: number;
}): HitsoundAreaLabel[] {
  const labels: HitsoundAreaLabel[] = [];
  const layout = getHitsoundLaneLayout(kind);

  // A folded row that is compared shows only its "same" stretches and what differs.
  if (showGaps && !(comparison && kind === 'line')) {
    const { top, bottom } = getNoAdditionsBounds(kind);
    for (const gap of gapPeriods) {
      const startX = toX(gap.startTimeMs);
      const endX = toX(gap.endTimeMs);
      if (endX - startX > 90 && endX >= visibleStartX && startX <= visibleEndX) {
        labels.push({
          key: `gap-${gap.startTimeMs}`,
          text: 'No additions',
          tone: 'gap',
          left: startX,
          width: endX - startX,
          top,
          height: bottom - top,
        });
      }
    }
  }

  if (comparison && kind === 'line') {
    for (const band of comparison.sameBands) {
      const { startX, endX } = getSameAreaX(layout, band, toX);
      if (endX - startX > 50 && endX >= visibleStartX && startX <= visibleEndX) {
        labels.push({
          key: `same-${band.startTimeMs}`,
          text: 'Same',
          tone: 'same',
          left: startX,
          width: endX - startX,
          top: layout.areaTop,
          height: layout.areaBottom - layout.areaTop,
        });
      }
    }
  }

  return labels;
}
