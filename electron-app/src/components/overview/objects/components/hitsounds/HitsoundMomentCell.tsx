import { Box, Text } from '@mantine/core';
import { HITSOUND_WINDOW_COLORS as COLORS } from './hitsoundWindowLayout.ts';
import { getSamplesetColor } from '../../../../../utils/samplesets.ts';
import { describeMomentDetail } from '../../hitsoundMomentDetails.ts';
import type { ObjectsOverviewDifficulty } from '../../../../../Types';
import type { HitsoundRowKind } from '../../context/HitsoundCompareContext.tsx';

const LINE_COLORS = {
  text: COLORS.text,
  file: COLORS.file,
  dimmed: COLORS.dimmed,
  different: COLORS.difference,
} as const;

/**
 * One row's part of the moment column, docked at the right edge: what this difficulty plays at
 * the picked moment, next to its own hits.
 */
export default function HitsoundMomentCell({
  difficulty,
  reference,
  timeMs,
  kind,
  height,
  width,
}: {
  difficulty: ObjectsOverviewDifficulty;
  reference: ObjectsOverviewDifficulty | null;
  timeMs: number;
  kind: HitsoundRowKind;
  height: number;
  width: number;
}) {
  const detail = describeMomentDetail({
    difficulty,
    reference,
    timeMs,
    full: kind === 'lanes',
    withTags: kind !== 'line',
  });

  return (
    <Box
      data-stop-timeline-pan="true"
      style={{
        position: 'sticky',
        right: 0,
        zIndex: 3,
        flex: `0 0 ${width}px`,
        marginLeft: -width,
        height,
        boxSizing: 'border-box',
        padding: '0 10px 0 12px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 2,
        overflow: 'hidden',
        background: detail.differs
          ? 'color-mix(in srgb, var(--mantine-color-dark-7) 88%, #99ccff)'
          : 'var(--mantine-color-dark-7)',
        border: '1px solid var(--mantine-color-dark-4)',
        borderRadius: 'var(--mantine-radius-sm)',
        cursor: 'default',
      }}
    >
      {detail.tags.length > 0 && (
        <Box style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
          {detail.tags.map((tag) => (
            <Box
              key={tag.label}
              component="span"
              style={{
                fontSize: 10,
                fontWeight: 800,
                borderRadius: 3,
                padding: '0 4px',
                lineHeight: '14px',
                color: '#161D28',
                background: getSamplesetColor(tag.sampleset),
              }}
            >
              {tag.label}
            </Box>
          ))}
        </Box>
      )}
      {detail.lines.map((line) => (
        <Text
          key={line.text}
          truncate
          title={line.text}
          fz={line.tone === 'file' ? 10 : 11}
          lh="13px"
          ff={line.tone === 'file' ? 'monospace' : undefined}
          c={LINE_COLORS[line.tone]}
        >
          {line.text}
        </Text>
      ))}
    </Box>
  );
}
