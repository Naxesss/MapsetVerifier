import type {
  ObjectsTimelineEdge,
  ObjectsTimelineObject,
  ObjectsTimelineSample,
} from '../../../Types';

export const HITSOUND_FLAG_NORMAL = 1;
export const HITSOUND_FLAG_WHISTLE = 2;
export const HITSOUND_FLAG_FINISH = 4;
export const HITSOUND_FLAG_CLAP = 8;

/** Same colours as the Snapshots hitsound grid, so a sampleset reads the same everywhere. */
export {
  SAMPLESET_COLORS,
  getSamplesetColor,
  getSamplesetLetter,
} from '../../../utils/samplesets.ts';

export const SAMPLESET_OVERLAY_ALPHA = 0.07;
export const SAMPLESET_ACCENT_ALPHA = 0.45;

export type HitsoundLayerVisibility = {
  body: boolean;
  ticks: boolean;
  sampleset: boolean;
  gaps: boolean;
};

export const DEFAULT_HITSOUND_LAYERS: HitsoundLayerVisibility = {
  body: true,
  ticks: true,
  sampleset: true,
  gaps: true,
};

export type TimelineViewMode = 'structure' | 'hitsounding';

/** Additions in the order the osu! editor lists them. Colour is never used for these: the letter
 * names the addition and its colour is the sampleset it plays from. */
export const HITSOUND_ADDITIONS = [
  { flag: HITSOUND_FLAG_WHISTLE, letter: 'W', label: 'Whistle' },
  { flag: HITSOUND_FLAG_FINISH, letter: 'F', label: 'Finish' },
  { flag: HITSOUND_FLAG_CLAP, letter: 'C', label: 'Clap' },
] as const;

export type HitsoundAddition = {
  flag: number;
  letter: string;
  label: string;
  sampleset: string;
};

/** What plays at one object edge: the hitnormal and any additions, each with its own sampleset. */
export type EdgeHitsound = {
  hitnormalSampleset: string;
  additions: HitsoundAddition[];
};

let canvasFontFamily: string | null = null;

/** The app's own font, so canvas letters match the surrounding UI. */
export function getCanvasFontFamily(): string {
  if (canvasFontFamily == null) {
    canvasFontFamily =
      (typeof document !== 'undefined' && getComputedStyle(document.body).fontFamily) ||
      'sans-serif';
  }
  return canvasFontFamily;
}

export function findObjectBodySample(
  samples: ObjectsTimelineSample[],
  timelineObject: ObjectsTimelineObject
): ObjectsTimelineSample | null {
  if (timelineObject.objectType === 'Circle') {
    return null;
  }

  const bodySamples = samples.filter((sample) => sample.source === 'Body');
  return findPrimaryBodySampleInRange(
    bodySamples,
    timelineObject.startTimeMs,
    timelineObject.endTimeMs
  );
}

export function isBaseEdgeSample(sample: ObjectsTimelineSample): boolean {
  return !sample.hitSound || sample.hitSound === 'Normal';
}

export function isBaseBodySample(sample: ObjectsTimelineSample): boolean {
  return sample.source === 'Body' && isBaseEdgeSample(sample);
}

export function isSliderWhistleSample(sample: ObjectsTimelineSample): boolean {
  if (sample.source !== 'Body' || isBaseBodySample(sample)) {
    return false;
  }

  const flags = parseHitSoundFlags(sample.hitSound);
  return flags === 0 || (flags & HITSOUND_FLAG_WHISTLE) !== 0;
}

export function getSliderWhistleSampleAtTime(
  samples: ObjectsTimelineSample[],
  timeMs: number,
  toleranceMs = 2
): ObjectsTimelineSample | null {
  let best: ObjectsTimelineSample | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const sample of samples) {
    if (!isSliderWhistleSample(sample)) {
      continue;
    }

    const distance = Math.abs(sample.timeMs - timeMs);
    if (distance > toleranceMs || distance >= bestDistance) {
      continue;
    }

    bestDistance = distance;
    best = sample;
  }

  return best;
}

export function buildBaseBodySampleByTime(
  samples: ObjectsTimelineSample[]
): Map<number, ObjectsTimelineSample> {
  const baseByTime = new Map<number, ObjectsTimelineSample>();

  for (const sample of samples) {
    if (isBaseBodySample(sample)) {
      baseByTime.set(sample.timeMs, sample);
    }
  }

  return baseByTime;
}

export function hasSliderBodyWhistle(flags: number): boolean {
  return (flags & HITSOUND_FLAG_WHISTLE) !== 0;
}

export function hasAnySliderBodyAddition(flags: number): boolean {
  return (
    (flags &
      (HITSOUND_FLAG_NORMAL |
        HITSOUND_FLAG_WHISTLE |
        HITSOUND_FLAG_FINISH |
        HITSOUND_FLAG_CLAP)) !==
    0
  );
}

type IndexedSample = {
  sample: ObjectsTimelineSample;
  index: number;
};

function lowerBoundTime<T>(
  items: readonly T[],
  timeMs: number,
  getTimeMs: (item: T) => number
): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (getTimeMs(items[mid]) < timeMs) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function findPrimaryBodySampleInRange(
  bodySamples: ObjectsTimelineSample[],
  startTimeMs: number,
  endTimeMs: number
): ObjectsTimelineSample | null {
  let fallback: ObjectsTimelineSample | null = null;

  for (const sample of bodySamples) {
    if (sample.timeMs < startTimeMs - 1 || sample.timeMs > endTimeMs + 1) {
      continue;
    }

    if (isBaseBodySample(sample)) {
      return sample;
    }

    fallback ??= sample;
  }

  return fallback;
}

/** Same winner as `findPrimaryBodySampleInRange`, scanning only the time slice. */
function findPrimaryBodySampleIndexed(
  sortedBodySamples: readonly IndexedSample[],
  startTimeMs: number,
  endTimeMs: number
): ObjectsTimelineSample | null {
  const rangeStart = startTimeMs - 1;
  const rangeEnd = endTimeMs + 1;
  const start = lowerBoundTime(sortedBodySamples, rangeStart, (item) => item.sample.timeMs);
  let end = lowerBoundTime(sortedBodySamples, rangeEnd, (item) => item.sample.timeMs);
  while (end < sortedBodySamples.length && sortedBodySamples[end].sample.timeMs <= rangeEnd) {
    end += 1;
  }

  let bestBase: IndexedSample | null = null;
  let bestAny: IndexedSample | null = null;

  for (let index = start; index < end; index += 1) {
    const item = sortedBodySamples[index];
    if (item.sample.timeMs < rangeStart || item.sample.timeMs > rangeEnd) {
      continue;
    }

    if (!bestAny || item.index < bestAny.index) {
      bestAny = item;
    }

    if (isBaseBodySample(item.sample) && (!bestBase || item.index < bestBase.index)) {
      bestBase = item;
    }
  }

  return (bestBase ?? bestAny)?.sample ?? null;
}

function indexEdgeSamples(samples: ObjectsTimelineSample[]): Map<number, IndexedSample[]> {
  const edgeSamplesByRoundedTime = new Map<number, IndexedSample[]>();

  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index];
    if (sample.source !== 'Edge') {
      continue;
    }

    const key = Math.round(sample.timeMs);
    const entry = { sample, index };
    const bucket = edgeSamplesByRoundedTime.get(key);
    if (bucket) {
      bucket.push(entry);
    } else {
      edgeSamplesByRoundedTime.set(key, [entry]);
    }
  }

  return edgeSamplesByRoundedTime;
}

/**
 * Same winner as `getPrimaryEdgeSample`. Among equal distances the earlier sample wins,
 * matching a forward scan that only replaces on a strictly smaller distance.
 */
function getPrimaryEdgeSampleFromIndex(
  edgeSamplesByRoundedTime: Map<number, IndexedSample[]>,
  edgeTimeMs: number,
  toleranceMs = 2
): ObjectsTimelineSample | null {
  const rounded = Math.round(edgeTimeMs);
  const radius = Math.ceil(toleranceMs) + 1;
  let bestHitNormal: ObjectsTimelineSample | null = null;
  let bestHitNormalDistance = Number.POSITIVE_INFINITY;
  let bestHitNormalIndex = Number.POSITIVE_INFINITY;
  let bestBase: ObjectsTimelineSample | null = null;
  let bestBaseDistance = Number.POSITIVE_INFINITY;
  let bestBaseIndex = Number.POSITIVE_INFINITY;
  let bestAny: ObjectsTimelineSample | null = null;
  let bestAnyDistance = Number.POSITIVE_INFINITY;
  let bestAnyIndex = Number.POSITIVE_INFINITY;

  for (let delta = -radius; delta <= radius; delta += 1) {
    const bucket = edgeSamplesByRoundedTime.get(rounded + delta);
    if (!bucket) {
      continue;
    }

    for (const entry of bucket) {
      const distance = Math.abs(entry.sample.timeMs - edgeTimeMs);
      if (distance > toleranceMs) {
        continue;
      }

      if (
        distance < bestAnyDistance ||
        (distance === bestAnyDistance && entry.index < bestAnyIndex)
      ) {
        bestAnyDistance = distance;
        bestAnyIndex = entry.index;
        bestAny = entry.sample;
      }

      if (
        isBaseEdgeSample(entry.sample) &&
        (distance < bestBaseDistance ||
          (distance === bestBaseDistance && entry.index < bestBaseIndex))
      ) {
        bestBaseDistance = distance;
        bestBaseIndex = entry.index;
        bestBase = entry.sample;
      }

      if (
        entry.sample.isBaseHitNormal &&
        (distance < bestHitNormalDistance ||
          (distance === bestHitNormalDistance && entry.index < bestHitNormalIndex))
      ) {
        bestHitNormalDistance = distance;
        bestHitNormalIndex = entry.index;
        bestHitNormal = entry.sample;
      }
    }
  }

  return bestHitNormal ?? bestBase ?? bestAny;
}

/**
 * Prefer the base hitnormal sample; osu! emits separate samples per addition at the same edge,
 * and an addition-banked hitnormal is indistinguishable from the real one by hit sound alone.
 */
export function getPrimaryEdgeSample(
  samples: ObjectsTimelineSample[],
  edgeTimeMs: number,
  toleranceMs = 2
): ObjectsTimelineSample | null {
  let bestHitNormal: ObjectsTimelineSample | null = null;
  let bestHitNormalDistance = Number.POSITIVE_INFINITY;
  let bestBase: ObjectsTimelineSample | null = null;
  let bestBaseDistance = Number.POSITIVE_INFINITY;
  let bestAny: ObjectsTimelineSample | null = null;
  let bestAnyDistance = Number.POSITIVE_INFINITY;

  for (const sample of samples) {
    if (sample.source !== 'Edge') {
      continue;
    }

    const distance = Math.abs(sample.timeMs - edgeTimeMs);
    if (distance > toleranceMs) {
      continue;
    }

    if (distance < bestAnyDistance) {
      bestAnyDistance = distance;
      bestAny = sample;
    }

    if (isBaseEdgeSample(sample) && distance < bestBaseDistance) {
      bestBaseDistance = distance;
      bestBase = sample;
    }

    if (sample.isBaseHitNormal && distance < bestHitNormalDistance) {
      bestHitNormalDistance = distance;
      bestHitNormal = sample;
    }
  }

  return bestHitNormal ?? bestBase ?? bestAny;
}

/**
 * Resolves what plays at one edge: the hitnormal's sampleset (same pick as the hover card) and
 * each addition with the sampleset it plays from. The edge's flags say which additions exist;
 * the samples say their sampleset, falling back to the hitnormal's when none was emitted.
 */
function resolveEdgeHitsound(
  edgeSamplesByRoundedTime: Map<number, IndexedSample[]>,
  edgeTimeMs: number,
  flags: number,
  toleranceMs = 2
): EdgeHitsound | null {
  const primary = getPrimaryEdgeSampleFromIndex(edgeSamplesByRoundedTime, edgeTimeMs, toleranceMs);
  if (!primary) {
    return null;
  }

  const rounded = Math.round(edgeTimeMs);
  const radius = Math.ceil(toleranceMs) + 1;
  const additionSamplesets = new Map<number, string>();
  for (let delta = -radius; delta <= radius; delta += 1) {
    for (const entry of edgeSamplesByRoundedTime.get(rounded + delta) ?? []) {
      if (Math.abs(entry.sample.timeMs - edgeTimeMs) > toleranceMs) {
        continue;
      }

      const sampleFlags = parseHitSoundFlags(entry.sample.hitSound);
      for (const addition of HITSOUND_ADDITIONS) {
        if (sampleFlags & addition.flag && !additionSamplesets.has(addition.flag)) {
          additionSamplesets.set(addition.flag, entry.sample.sampleset);
        }
      }
    }
  }

  const presentFlags = flags || [...additionSamplesets.keys()].reduce((all, flag) => all | flag, 0);
  const additions = HITSOUND_ADDITIONS.filter((addition) => presentFlags & addition.flag).map(
    (addition) => ({
      ...addition,
      sampleset: additionSamplesets.get(addition.flag) ?? primary.sampleset,
    })
  );

  return { hitnormalSampleset: primary.sampleset, additions };
}

/** Same as the timeline draws it, for the hover card. */
export function getEdgeHitsound(
  samples: ObjectsTimelineSample[],
  edgeTimeMs: number,
  flags: number
): EdgeHitsound | null {
  return resolveEdgeHitsound(indexEdgeSamples(samples), edgeTimeMs, flags);
}

export type HitsoundDrawCache = {
  edgeHitsounds: Map<ObjectsTimelineEdge, EdgeHitsound>;
  bodySampleByObject: Map<ObjectsTimelineObject, ObjectsTimelineSample | null>;
};

export function buildHitsoundDrawCache(
  timelineObjects: ObjectsTimelineObject[],
  samples: ObjectsTimelineSample[]
): HitsoundDrawCache {
  const bodySamples: IndexedSample[] = [];
  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index];
    if (sample.source === 'Body') {
      bodySamples.push({ sample, index });
    }
  }

  const sortedBodySamples = bodySamples
    .slice()
    .sort((left, right) => left.sample.timeMs - right.sample.timeMs || left.index - right.index);

  const bodySampleByObject = new Map<ObjectsTimelineObject, ObjectsTimelineSample | null>();
  const edgeHitsounds = new Map<ObjectsTimelineEdge, EdgeHitsound>();
  const edgeSamplesByRoundedTime = indexEdgeSamples(samples);

  for (const object of timelineObjects) {
    for (const edge of object.edges) {
      const flags =
        edge.hitSoundFlags ?? (object.objectType === 'Circle' ? object.hitSoundFlags : 0) ?? 0;
      const resolved = resolveEdgeHitsound(edgeSamplesByRoundedTime, edge.timeMs, flags);
      if (resolved) {
        edgeHitsounds.set(edge, resolved);
      }
    }

    if (object.objectType === 'Circle') {
      continue;
    }

    bodySampleByObject.set(
      object,
      findPrimaryBodySampleIndexed(sortedBodySamples, object.startTimeMs, object.endTimeMs)
    );
  }

  return { edgeHitsounds, bodySampleByObject };
}

export function parseHitSoundFlags(hitSound: string | null | undefined): number {
  const text = String(hitSound ?? '').toLowerCase();
  let flags = 0;

  if (text.includes('normal')) {
    flags |= HITSOUND_FLAG_NORMAL;
  }
  if (text.includes('whistle')) {
    flags |= HITSOUND_FLAG_WHISTLE;
  }
  if (text.includes('finish')) {
    flags |= HITSOUND_FLAG_FINISH;
  }
  if (text.includes('clap')) {
    flags |= HITSOUND_FLAG_CLAP;
  }

  if (flags === 0 && /^[0-9]+$/.test(text.trim())) {
    return Number.parseInt(text, 10);
  }

  return flags;
}

export function formatSampleBankLine(sampleset: string, customIndex: number): string {
  const bank = sampleset || 'Normal';
  return customIndex > 1 ? `${bank} · #${customIndex}` : bank;
}

export function formatSampleLabel(sample: ObjectsTimelineSample): string {
  const parts = [
    sample.partName,
    sample.hitSound,
    sample.sampleset,
    sample.customIndex > 1 ? `#${sample.customIndex}` : null,
  ].filter(Boolean);
  return parts.join(' · ');
}

export function findNearestSample(
  samples: ObjectsTimelineSample[],
  timestampMs: number,
  toleranceMs = 15
): ObjectsTimelineSample | null {
  let best: ObjectsTimelineSample | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const sample of samples) {
    const distance = Math.abs(sample.timeMs - timestampMs);
    if (distance > toleranceMs) continue;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = sample;
    }
  }

  return best;
}

export function isHitsoundViewAvailable(mode: string | undefined): boolean {
  return mode === 'Standard' || mode === 'Catch';
}
