import { findLowerBoundIndex, getTimelineTimeFromX, getTimelineX } from './timelineUtils.ts';
import type {
  ObjectsHitsoundSection,
  ObjectsOverviewDifficulty,
  ObjectsTimingSegment,
} from '../../../Types';

/**
 * One stretch of a difficulty with one sound (sampleset, index, volume, kiai), one red line and
 * the snapping its hits use there, so the grid can show 1/3 where the map is in 1/3.
 */
export type HitsoundSnapSection = {
  startTimeMs: number;
  endTimeMs: number;
  sampleset: string;
  customIndex: number;
  /** Null when the API is too old to send it. */
  volume: number | null;
  kiai: boolean;
  offsetMs: number;
  msPerBeat: number;
  meter: number;
  divisor: number;
};

/** Tried in this order, so a section of only 1/1 and 1/2 hits still gets the usual 1/4 grid. */
const DIVISOR_ORDER = [4, 3, 6, 8, 12, 16] as const;
const SNAP_TOLERANCE_MS = 2;

function isOnDivisor(timeMs: number, segment: ObjectsTimingSegment, divisor: number) {
  const step = segment.msPerBeat / divisor;
  const ticks = (timeMs - segment.offsetMs) / step;
  return Math.abs(ticks - Math.round(ticks)) * step <= SNAP_TOLERANCE_MS;
}

function pickDivisor(edgeTimes: number[], segment: ObjectsTimingSegment, fallback: number) {
  // A hit that sits on no snap at all says nothing about the section's grid, so one unsnapped
  // hit does not throw the whole section onto another grid.
  const snapped = edgeTimes.filter((timeMs) =>
    DIVISOR_ORDER.some((divisor) => isOnDivisor(timeMs, segment, divisor))
  );
  if (snapped.length === 0) {
    return fallback;
  }
  return (
    DIVISOR_ORDER.find((divisor) =>
      snapped.every((timeMs) => isOnDivisor(timeMs, segment, divisor))
    ) ?? fallback
  );
}

/** The sound sections from the API, or one per red line for an older API. */
function getSoundSections(difficulty: ObjectsOverviewDifficulty): ObjectsHitsoundSection[] {
  if (difficulty.hitsoundSections && difficulty.hitsoundSections.length > 0) {
    return difficulty.hitsoundSections;
  }
  return difficulty.timingSegments.map((segment) => ({
    startTimeMs: segment.startTimeMs,
    endTimeMs: segment.endTimeMs,
    sampleset: segment.sampleset ?? 'Normal',
    customIndex: segment.customIndex ?? 0,
    volume: Number.NaN,
    kiai: false,
  }));
}

const sectionsByDifficulty = new WeakMap<ObjectsOverviewDifficulty, HitsoundSnapSection[]>();

export function getHitsoundSnapSections(
  difficulty: ObjectsOverviewDifficulty
): HitsoundSnapSection[] {
  const cached = sectionsByDifficulty.get(difficulty);
  if (cached) {
    return cached;
  }

  const segments = difficulty.timingSegments
    .filter((segment) => segment.msPerBeat > 0)
    .slice()
    .sort((left, right) => left.startTimeMs - right.startTimeMs);
  const edgeTimes = difficulty.timelineObjects
    .flatMap((object) => object.edges.map((edge) => edge.timeMs))
    .sort((left, right) => left - right);

  const result: HitsoundSnapSection[] = [];
  if (segments.length > 0) {
    const sounds = [...getSoundSections(difficulty)].sort(
      (left, right) => left.startTimeMs - right.startTimeMs
    );
    // Before the first red line the game uses the first one, and so does the grid.
    const boundaries = new Set<number>();
    for (const sound of sounds) {
      boundaries.add(sound.startTimeMs);
    }
    for (const segment of segments) {
      boundaries.add(segment.startTimeMs);
    }
    const starts = [...boundaries].sort((left, right) => left - right);
    const endMs = Math.max(
      segments[segments.length - 1].endTimeMs,
      sounds.length > 0 ? sounds[sounds.length - 1].endTimeMs : 0
    );

    let previousDivisor = 4;
    // The starts go up, so the red line and sound section in force only ever move forward.
    let segmentIndex = 0;
    let soundIndex = 0;
    starts.forEach((startMs, index) => {
      while (
        segmentIndex + 1 < segments.length &&
        segments[segmentIndex + 1].startTimeMs <= startMs + 1
      ) {
        segmentIndex++;
      }
      while (soundIndex + 1 < sounds.length && sounds[soundIndex + 1].startTimeMs <= startMs + 1) {
        soundIndex++;
      }
      const stopMs = index + 1 < starts.length ? starts[index + 1] : endMs;
      if (stopMs <= startMs) {
        return;
      }
      const segment = segments[segmentIndex];
      const sound = sounds[soundIndex];
      const from = findLowerBoundIndex(edgeTimes, startMs - SNAP_TOLERANCE_MS, (time) => time);
      const to = findLowerBoundIndex(edgeTimes, stopMs - SNAP_TOLERANCE_MS, (time) => time);
      const divisor = pickDivisor(edgeTimes.slice(from, to), segment, previousDivisor);
      previousDivisor = divisor;

      const volume = sound && Number.isFinite(sound.volume) ? sound.volume : null;
      const last = result[result.length - 1];
      const same =
        last &&
        last.offsetMs === segment.offsetMs &&
        last.divisor === divisor &&
        last.sampleset === (sound?.sampleset ?? 'Normal') &&
        last.customIndex === (sound?.customIndex ?? 0) &&
        last.volume === volume &&
        last.kiai === (sound?.kiai ?? false);
      if (same) {
        last.endTimeMs = stopMs;
        return;
      }
      result.push({
        startTimeMs: startMs,
        endTimeMs: stopMs,
        sampleset: sound?.sampleset ?? 'Normal',
        customIndex: sound?.customIndex ?? 0,
        volume,
        kiai: sound?.kiai ?? false,
        offsetMs: segment.offsetMs,
        msPerBeat: segment.msPerBeat,
        meter: Math.max(1, segment.meter),
        divisor,
      });
    });
  }

  sectionsByDifficulty.set(difficulty, result);
  return result;
}

export function findSnapSectionAt(
  sections: HitsoundSnapSection[],
  timeMs: number
): HitsoundSnapSection | null {
  let found: HitsoundSnapSection | null = null;
  for (const section of sections) {
    if (section.startTimeMs <= timeMs + 1) {
      found = section;
    } else {
      break;
    }
  }
  return found ?? sections[0] ?? null;
}

/** The same colours the editor gives each snap, so 1/3 reads as 1/3 at a glance. */
const SNAP_RGB: Record<number, string> = {
  2: '255, 107, 107',
  3: '204, 93, 232',
  4: '77, 171, 247',
  6: '204, 93, 232',
  8: '250, 176, 5',
  12: '134, 149, 171',
  16: '134, 149, 171',
};

function getTickColor(index: number, divisor: number, meter: number): string {
  if (index % (divisor * meter) === 0) {
    return 'rgba(255, 255, 255, 0.22)';
  }
  if (index % divisor === 0) {
    return 'rgba(255, 255, 255, 0.09)';
  }
  // Which snap this tick lands on: the half beat of a 1/4 grid is a 1/2 tick.
  let snap = divisor;
  for (const candidate of [2, 3, 4, 6, 8, 12, 16]) {
    if (divisor % candidate === 0 && (index * candidate) % divisor === 0) {
      snap = candidate;
      break;
    }
  }
  return `rgba(${SNAP_RGB[snap] ?? SNAP_RGB[4]}, 0.14)`;
}

/** Minimum room between two drawn ticks, so a zoomed-out view does not turn into a solid wall. */
const MIN_TICK_SPACING_PX = 4;

/** Full-height snap lines, coloured per snap, with each section's own snapping. */
export function drawHitsoundSnapGrid(
  ctx: CanvasRenderingContext2D,
  {
    sections,
    startTimeMs,
    durationMs,
    width,
    visibleStartX,
    visibleEndX,
    height,
  }: {
    sections: HitsoundSnapSection[];
    startTimeMs: number;
    durationMs: number;
    width: number;
    visibleStartX: number;
    visibleEndX: number;
    height: number;
  }
) {
  const windowStartMs = getTimelineTimeFromX(visibleStartX, startTimeMs, durationMs, width);
  const windowEndMs = getTimelineTimeFromX(visibleEndX, startTimeMs, durationMs, width);
  const pxPerMs = width / durationMs;

  for (const section of sections) {
    const fromMs = Math.max(section.startTimeMs, windowStartMs);
    const toMs = Math.min(section.endTimeMs, windowEndMs);
    if (toMs <= fromMs) {
      continue;
    }

    // Thin the grid out when zoomed out: first the snaps, then the beats.
    let divisor = section.divisor;
    let stepMs = section.msPerBeat / divisor;
    if (stepMs * pxPerMs < MIN_TICK_SPACING_PX) {
      divisor = 1;
      stepMs = section.msPerBeat;
    }
    if (stepMs * pxPerMs < MIN_TICK_SPACING_PX) {
      continue;
    }

    const firstIndex = Math.ceil((fromMs - section.offsetMs) / stepMs - 1e-6);
    for (let index = firstIndex; ; index += 1) {
      const timeMs = section.offsetMs + index * stepMs;
      if (timeMs > toMs) {
        break;
      }
      const x = Math.round(getTimelineX(timeMs, startTimeMs, durationMs, width)) + 0.5;
      ctx.fillStyle = getTickColor(
        ((index % (divisor * section.meter)) + divisor * section.meter) % (divisor * section.meter),
        divisor,
        section.meter
      );
      ctx.fillRect(x - 0.5, 0, 1, height);
    }
  }
}
