import { Box, Text, Tooltip } from '@mantine/core';
import { HITSOUND_WINDOW_COLORS as COLORS } from './hitsoundWindowLayout.ts';
import SamplesetChip from './SamplesetChip.tsx';
import { getSamplesetColor } from '../../../../../utils/samplesets.ts';
import { describeMomentDetail } from '../../hitsoundMomentDetails.ts';
import type { ObjectsOverviewDifficulty } from '../../../../../Types';
import type { HitsoundRowKind } from '../../context/HitsoundCompareContext.tsx';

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
        // The row's rounding goes around it, so only the side towards the timeline needs a line.
        borderLeft: '1px solid var(--mantine-color-dark-4)',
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
                fontSize: 11,
                fontWeight: 700,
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
      {detail.note && (
        <Text fz={11} lh="13px" c={COLORS.dimmed} truncate>
          {detail.note}
        </Text>
      )}
      {detail.full && (
        <>
          <Box
            style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 2 }}
          >
            <Text fz={11} lh="13px" fw={700} c={COLORS.text} truncate>
              {detail.full.partName}
            </Text>
            {detail.full.volume !== null && (
              <Text fz={11} lh="13px" c={COLORS.dimmed} style={{ flexShrink: 0 }}>
                {detail.full.volume}%
              </Text>
            )}
          </Box>
          {detail.full.files.length > 0 && (
            <Tooltip label={detail.full.source} position="left">
              <Box style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {detail.full.files.map((file) => (
                  <Box key={file.name} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <SamplesetChip sampleset={file.sampleset} />
                    <Text fz={11} lh="13px" c={COLORS.text} truncate>
                      {file.name}
                    </Text>
                  </Box>
                ))}
              </Box>
            </Tooltip>
          )}
        </>
      )}
    </Box>
  );
}
