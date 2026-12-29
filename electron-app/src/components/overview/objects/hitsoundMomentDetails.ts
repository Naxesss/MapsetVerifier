import {
  describeHitsoundDifference,
  findMomentNear,
  getDifficultyHitsounds,
  type HitsoundMoment,
} from './hitsoundComparison.ts';
import { findSnapSectionAt, getHitsoundSnapSections } from './hitsoundSnap.ts';
import { getSamplesetLetter } from '../../../utils/samplesets.ts';
import type { ObjectsOverviewDifficulty } from '../../../Types';

const FRACTIONS: [number, string][] = [
  [1 / 4, '1/4'],
  [1 / 3, '1/3'],
  [1 / 2, '1/2'],
  [2 / 3, '2/3'],
  [3 / 4, '3/4'],
  [1 / 6, '1/6'],
  [5 / 6, '5/6'],
  [1 / 8, '1/8'],
  [3 / 8, '3/8'],
  [5 / 8, '5/8'],
  [7 / 8, '7/8'],
];

/** Where a moment sits in the song, as a mapper counts it: "Bar 12, beat 3 + 1/2". */
export function describeBeatPosition(
  difficulty: ObjectsOverviewDifficulty,
  timeMs: number
): string {
  const segments = difficulty.timingSegments
    .filter((segment) => segment.msPerBeat > 0)
    .slice()
    .sort((left, right) => left.startTimeMs - right.startTimeMs);
  if (segments.length === 0) {
    return '';
  }

  let barsBefore = 0;
  let segment = segments[0];
  for (let index = 0; index < segments.length; index += 1) {
    const current = segments[index];
    if (index > 0 && current.startTimeMs > timeMs + 1) {
      break;
    }
    segment = current;
    const next = segments[index + 1];
    if (next && next.startTimeMs <= timeMs + 1) {
      const barMs = current.msPerBeat * Math.max(1, current.meter);
      barsBefore += Math.max(0, Math.ceil((next.startTimeMs - current.startTimeMs) / barMs - 1e-6));
    }
  }

  const meter = Math.max(1, segment.meter);
  const beats = (timeMs - segment.offsetMs) / segment.msPerBeat;
  const bar = Math.floor(beats / meter);
  const beatInBar = beats - bar * meter;
  const beat = Math.floor(beatInBar + 1e-3);
  const fraction = beatInBar - beat;
  const named = FRACTIONS.find(([value]) => Math.abs(value - fraction) < 0.02);
  return `Bar ${barsBefore + bar + 1}, beat ${beat + 1}${named ? ` + ${named[1]}` : ''}`;
}

export type MomentTag = { label: string; sampleset: string };

export type MomentDetail = {
  /** What plays, one label per sound. Empty when `note` says enough. */
  tags: MomentTag[];
  /** Said instead of the labels, such as "Same". */
  note: string | null;
  differs: boolean;
  /** Everything about the moment, only for the difficulty in focus. */
  full: {
    partName: string;
    volume: number | null;
    files: { name: string; sampleset: string }[];
    /** Where the files come from. */
    source: string;
  } | null;
};

function tagsFor(moment: HitsoundMoment): MomentTag[] {
  const hitsound = moment.hitsound;
  if (!hitsound) {
    return [];
  }
  return [
    {
      label: `${getSamplesetLetter(hitsound.hitnormalSampleset)} hit`,
      sampleset: hitsound.hitnormalSampleset,
    },
    ...hitsound.additions.map((addition) => ({
      label: `${getSamplesetLetter(addition.sampleset)} ${addition.label.toLowerCase()}`,
      sampleset: addition.sampleset,
    })),
  ];
}

function customIndexAt(difficulty: ObjectsOverviewDifficulty, timeMs: number): number {
  const sample = (difficulty.timelineSamples ?? []).find(
    (candidate) => candidate.source === 'Edge' && Math.abs(candidate.timeMs - timeMs) <= 2
  );
  return (
    sample?.customIndex ??
    findSnapSectionAt(getHitsoundSnapSections(difficulty), timeMs)?.customIndex ??
    0
  );
}

/**
 * What one row says at the picked moment. The difficulty in focus gets everything (what plays,
 * how loud and from which files); the others show what they play, lit up where it differs from
 * the compared difficulty, or only that it is the same.
 */
export function describeMomentDetail({
  difficulty,
  reference,
  timeMs,
  full,
}: {
  difficulty: ObjectsOverviewDifficulty;
  reference: ObjectsOverviewDifficulty | null;
  timeMs: number;
  full: boolean;
}): MomentDetail {
  const moment = findMomentNear(getDifficultyHitsounds(difficulty), timeMs);
  if (!moment) {
    return { tags: [], note: 'No hit', differs: false, full: null };
  }

  const theirs =
    reference && reference !== difficulty
      ? findMomentNear(getDifficultyHitsounds(reference), timeMs)
      : null;
  const differs = !!theirs && describeHitsoundDifference(moment.hitsound, theirs.hitsound) !== null;

  if (full) {
    const index = customIndexAt(difficulty, timeMs);
    const suffix = index > 1 ? String(index) : '';
    const hitsound = moment.hitsound;
    const files = hitsound
      ? [
          { sound: 'normal', sampleset: hitsound.hitnormalSampleset },
          ...hitsound.additions.map((addition) => ({
            sound: addition.label.toLowerCase(),
            sampleset: addition.sampleset,
          })),
        ].map(({ sound, sampleset }) => ({
          name: `${sampleset.toLowerCase()}-hit${sound}${suffix}.wav`,
          sampleset,
        }))
      : [];

    return {
      tags: [],
      note: null,
      differs,
      full: {
        partName: moment.partName,
        volume: findSnapSectionAt(getHitsoundSnapSections(difficulty), timeMs)?.volume ?? null,
        files,
        source: index === 0 ? 'Sounds from the skin' : 'From the mapset, if it has these files',
      },
    };
  }

  // A row that plays exactly what the compared difficulty plays only says so, which keeps the
  // ones that differ standing out.
  if (theirs && !differs) {
    return { tags: [], note: 'Same', differs, full: null };
  }
  return { tags: tagsFor(moment), note: null, differs, full: null };
}
