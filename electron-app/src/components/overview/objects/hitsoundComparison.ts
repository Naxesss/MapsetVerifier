import {
  buildHitsoundDrawCache,
  isSliderWhistleSample,
  type EdgeHitsound,
  type HitsoundDrawCache,
} from './hitsoundUtils.ts';
import { findLowerBoundIndex } from './timelineUtils.ts';
import { getSamplesetLetter } from '../../../utils/samplesets.ts';
import type {
  ObjectsHitsoundGapPeriod,
  ObjectsOverviewDifficulty,
  ObjectsTimelineObject,
} from '../../../Types';

/** Two edges this close together are the same moment, as in the rest of the hitsound view. */
const SAME_MOMENT_TOLERANCE_MS = 2;

/** One edge of one difficulty, with what it plays. */
export type HitsoundMoment = {
  timeMs: number;
  partName: string;
  objectType: string;
  hitsound: EdgeHitsound | null;
};

/** What a difficulty plays, edge by edge, built once per difficulty and shared by every row. */
export type DifficultyHitsounds = {
  cache: HitsoundDrawCache;
  moments: HitsoundMoment[];
  byRoundedTime: Map<number, HitsoundMoment>;
  /** The sampleset each slider's sliderwhistle plays from, for sliders that have one. */
  sliderWhistleSampleset: Map<ObjectsTimelineObject, string>;
};

const hitsoundsByDifficulty = new WeakMap<ObjectsOverviewDifficulty, DifficultyHitsounds>();

export function getDifficultyHitsounds(difficulty: ObjectsOverviewDifficulty): DifficultyHitsounds {
  const cached = hitsoundsByDifficulty.get(difficulty);
  if (cached) {
    return cached;
  }

  const cache = buildHitsoundDrawCache(
    difficulty.timelineObjects,
    difficulty.timelineSamples ?? []
  );
  const moments: HitsoundMoment[] = [];
  const byRoundedTime = new Map<number, HitsoundMoment>();

  for (const object of difficulty.timelineObjects) {
    for (const edge of object.edges) {
      const key = Math.round(edge.timeMs);
      if (byRoundedTime.has(key)) {
        continue;
      }

      const moment: HitsoundMoment = {
        timeMs: edge.timeMs,
        partName: edge.partName,
        objectType: object.objectType,
        hitsound: cache.edgeHitsounds.get(edge) ?? null,
      };
      moments.push(moment);
      byRoundedTime.set(key, moment);
    }
  }

  moments.sort((left, right) => left.timeMs - right.timeMs);

  const whistleSamples = (difficulty.timelineSamples ?? [])
    .filter(isSliderWhistleSample)
    .sort((left, right) => left.timeMs - right.timeMs);
  const sliderWhistleSampleset = new Map<ObjectsTimelineObject, string>();
  for (const object of difficulty.timelineObjects) {
    if (object.objectType !== 'Slider') {
      continue;
    }
    const index = findLowerBoundIndex(
      whistleSamples,
      object.startTimeMs - 1,
      (sample) => sample.timeMs
    );
    const whistle = whistleSamples[index];
    if (whistle && whistle.timeMs <= object.endTimeMs + 1) {
      sliderWhistleSampleset.set(object, whistle.sampleset);
    }
  }

  const result = { cache, moments, byRoundedTime, sliderWhistleSampleset };
  hitsoundsByDifficulty.set(difficulty, result);
  return result;
}

export function findMomentNear(
  hitsounds: DifficultyHitsounds,
  timeMs: number
): HitsoundMoment | null {
  const rounded = Math.round(timeMs);
  for (let delta = 0; delta <= SAME_MOMENT_TOLERANCE_MS; delta += 1) {
    const match =
      hitsounds.byRoundedTime.get(rounded + delta) ?? hitsounds.byRoundedTime.get(rounded - delta);
    if (match && Math.abs(match.timeMs - timeMs) <= SAME_MOMENT_TOLERANCE_MS) {
      return match;
    }
  }
  return null;
}

function hasAdditions(moment: HitsoundMoment): boolean {
  return (moment.hitsound?.additions.length ?? 0) > 0;
}

/**
 * How one edge sounds different from the same moment in the compared difficulty, in a few words,
 * or null when both play the same thing.
 */
export function describeHitsoundDifference(
  mine: EdgeHitsound | null,
  theirs: EdgeHitsound | null
): string | null {
  if (!mine || !theirs) {
    return null;
  }

  if (mine.hitnormalSampleset !== theirs.hitnormalSampleset) {
    return `${getSamplesetLetter(mine.hitnormalSampleset)} hit, not ${getSamplesetLetter(theirs.hitnormalSampleset)}`;
  }

  const notes: string[] = [];
  for (const addition of theirs.additions) {
    const own = mine.additions.find((candidate) => candidate.flag === addition.flag);
    if (!own) {
      notes.push(`no ${addition.label.toLowerCase()}`);
    } else if (own.sampleset !== addition.sampleset) {
      notes.push(
        `${getSamplesetLetter(own.sampleset)} ${addition.label.toLowerCase()}, not ${getSamplesetLetter(addition.sampleset)}`
      );
    }
  }
  for (const addition of mine.additions) {
    if (!theirs.additions.some((candidate) => candidate.flag === addition.flag)) {
      notes.push(`extra ${addition.label.toLowerCase()}`);
    }
  }

  if (notes.length === 0) {
    return null;
  }
  const text = notes.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A stretch where every hit sounds the same as in the compared difficulty. */
export type SameHitsoundBand = {
  startTimeMs: number;
  endTimeMs: number;
  /** Whether each end stops at a hit that differs, so the drawing keeps that hit visible. */
  startsAtBreak: boolean;
  endsAtBreak: boolean;
};

export type HitsoundRowComparison = {
  /** Edges that play something else than the same moment in the compared difficulty. */
  differenceTimes: number[];
  /** Edges the compared difficulty has no hit for, that still have additions. */
  extraTimes: number[];
  sameBands: SameHitsoundBand[];
};

export const EMPTY_ROW_COMPARISON: HitsoundRowComparison = {
  differenceTimes: [],
  extraTimes: [],
  sameBands: [],
};

/** At least this many hits have to line up before a stretch is folded into a "same" area. */
const MIN_MATCHING_HITS_PER_BAND = 2;

function subtractPeriods(
  bands: SameHitsoundBand[],
  periods: ObjectsHitsoundGapPeriod[]
): SameHitsoundBand[] {
  let result = bands;
  for (const period of periods) {
    if (period.endTimeMs <= period.startTimeMs) {
      continue;
    }

    const next: SameHitsoundBand[] = [];
    for (const band of result) {
      if (period.endTimeMs <= band.startTimeMs || period.startTimeMs >= band.endTimeMs) {
        next.push(band);
        continue;
      }
      if (period.startTimeMs > band.startTimeMs) {
        next.push({ ...band, endTimeMs: period.startTimeMs, endsAtBreak: false });
      }
      if (period.endTimeMs < band.endTimeMs) {
        next.push({ ...band, startTimeMs: period.endTimeMs, startsAtBreak: false });
      }
    }
    result = next;
  }
  return result;
}

/**
 * Compares one difficulty with another, moment by moment. Between two breaks (a hit that sounds
 * different, or an extra hit with additions that could not have been copied), a stretch where at
 * least two hits line up and all of them sound the same becomes one "same" area. Parts without
 * additions keep their own area, so they are cut out.
 */
export function compareDifficultyHitsounds(
  row: DifficultyHitsounds,
  reference: DifficultyHitsounds,
  gapPeriods: ObjectsHitsoundGapPeriod[]
): HitsoundRowComparison {
  const differenceTimes: number[] = [];
  const extraTimes: number[] = [];
  const matched: boolean[] = [];

  for (const moment of row.moments) {
    const other = findMomentNear(reference, moment.timeMs);
    if (!other) {
      matched.push(false);
      if (hasAdditions(moment)) {
        extraTimes.push(moment.timeMs);
      }
      continue;
    }

    matched.push(true);
    if (describeHitsoundDifference(moment.hitsound, other.hitsound)) {
      differenceTimes.push(moment.timeMs);
    }
  }

  const breaks = new Set([...differenceTimes, ...extraTimes]);
  const bands: SameHitsoundBand[] = [];
  let segmentStart: number | null = null;
  let previousBreak: number | null = null;
  let lastTime: number | null = null;
  let matchingInSegment = 0;

  const closeSegment = (nextBreak: number | null) => {
    if (
      segmentStart !== null &&
      lastTime !== null &&
      matchingInSegment >= MIN_MATCHING_HITS_PER_BAND
    ) {
      bands.push({
        startTimeMs: previousBreak ?? segmentStart,
        endTimeMs: nextBreak ?? lastTime,
        startsAtBreak: previousBreak !== null,
        endsAtBreak: nextBreak !== null,
      });
    }
    segmentStart = null;
    lastTime = null;
    matchingInSegment = 0;
  };

  row.moments.forEach((moment, index) => {
    if (breaks.has(moment.timeMs)) {
      closeSegment(moment.timeMs);
      previousBreak = moment.timeMs;
      return;
    }
    segmentStart ??= moment.timeMs;
    lastTime = moment.timeMs;
    if (matched[index]) {
      matchingInSegment += 1;
    }
  });
  closeSegment(null);

  return { differenceTimes, extraTimes, sameBands: subtractPeriods(bands, gapPeriods) };
}

/** The closest edge to a time in any of the given difficulties, within the tolerance. */
export function findNearestMomentTime(
  difficulties: DifficultyHitsounds[],
  timeMs: number,
  toleranceMs: number
): number | null {
  let best: number | null = null;
  for (const hitsounds of difficulties) {
    const index = findLowerBoundIndex(hitsounds.moments, timeMs, (moment) => moment.timeMs);
    for (const candidate of [hitsounds.moments[index - 1], hitsounds.moments[index]]) {
      if (!candidate) {
        continue;
      }
      const distance = Math.abs(candidate.timeMs - timeMs);
      if (distance <= toleranceMs && (best === null || distance < Math.abs(best - timeMs))) {
        best = candidate.timeMs;
      }
    }
  }
  return best;
}
