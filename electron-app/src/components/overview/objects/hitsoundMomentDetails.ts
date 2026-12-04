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
  tags: MomentTag[];
  /** Plain lines under the tags, with the tone they are shown in. */
  lines: { text: string; tone: 'text' | 'file' | 'dimmed' | 'different' }[];
  differs: boolean;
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
 * how loud and from which files); the others say how they differ from the compared difficulty.
 */
export function describeMomentDetail({
  difficulty,
  reference,
  timeMs,
  full,
  withTags,
}: {
  difficulty: ObjectsOverviewDifficulty;
  reference: ObjectsOverviewDifficulty | null;
  timeMs: number;
  full: boolean;
  withTags: boolean;
}): MomentDetail {
  const moment = findMomentNear(getDifficultyHitsounds(difficulty), timeMs);
  if (!moment) {
    return { tags: [], lines: [{ text: 'No hit here', tone: 'dimmed' }], differs: false };
  }

  const tags = withTags ? tagsFor(moment) : [];
  const lines: MomentDetail['lines'] = [];
  const theirs =
    reference && reference !== difficulty
      ? findMomentNear(getDifficultyHitsounds(reference), timeMs)
      : null;
  const difference = theirs ? describeHitsoundDifference(moment.hitsound, theirs.hitsound) : null;

  if (full) {
    const section = findSnapSectionAt(getHitsoundSnapSections(difficulty), timeMs);
    const volume = section?.volume;
    lines.push({
      text:
        volume !== null && volume !== undefined
          ? `${moment.partName} · volume ${volume}%`
          : moment.partName,
      tone: 'text',
    });
    const index = customIndexAt(difficulty, timeMs);
    const suffix = index > 1 ? String(index) : '';
    const hitsound = moment.hitsound;
    if (hitsound) {
      lines.push({
        text: `${hitsound.hitnormalSampleset.toLowerCase()}-hitnormal${suffix}.wav`,
        tone: 'file',
      });
      for (const addition of hitsound.additions) {
        lines.push({
          text: `${addition.sampleset.toLowerCase()}-hit${addition.label.toLowerCase()}${suffix}.wav`,
          tone: 'file',
        });
      }
    }
    lines.push({
      text: index === 0 ? 'Sounds from the skin' : 'From the mapset, if it has these files',
      tone: 'dimmed',
    });
  }

  if (difference) {
    lines.push({ text: difference, tone: 'different' });
  } else if (reference && reference !== difficulty && !full) {
    lines.push({
      text: theirs ? `Same as ${reference.version}` : `Not in ${reference.version}`,
      tone: 'dimmed',
    });
  }

  return { tags, lines, differs: difference !== null };
}
