import { Box, Group, Stack, Text } from '@mantine/core';
import { withAlpha } from '../../../../utils/color.ts';
import { SAMPLESET_COLORS, getSamplesetLetter } from '../hitsoundUtils.ts';
import {
  BODY_ALPHA,
  CHIP_TEXT_COLOR,
  DIFFERENCE_COLOR,
  NO_ADDITIONS_COLOR,
  SAME_AREA_BORDER,
  SAME_AREA_FILL,
} from '../timelineHitsoundLanes.ts';
import type { ReactNode } from 'react';

const { Normal: NORMAL, Soft: SOFT } = SAMPLESET_COLORS;

/** A small copy of one hit as the lanes draw it: the colour and letter are its sampleset. */
export function ChipPreview({ sampleset, size = 14 }: { sampleset: string; size?: number }) {
  const color = SAMPLESET_COLORS[sampleset as keyof typeof SAMPLESET_COLORS] ?? NORMAL;
  return (
    <Box
      style={{
        width: size,
        height: size - 2,
        borderRadius: 3,
        background: color,
        color: CHIP_TEXT_COLOR,
        fontSize: 9,
        fontWeight: 800,
        lineHeight: `${size - 2}px`,
        textAlign: 'center',
        flexShrink: 0,
      }}
    >
      {getSamplesetLetter(sampleset)}
    </Box>
  );
}

function BarPreview({ color, height = 4 }: { color: string; height?: number }) {
  return <Box style={{ width: 24, height, borderRadius: 2, background: color, flexShrink: 0 }} />;
}

function DotPreview({ color }: { color: string }) {
  return (
    <Box style={{ width: 5, height: 5, borderRadius: '50%', background: color, flexShrink: 0 }} />
  );
}

function AreaPreview({
  fill,
  border,
  dashed = false,
}: {
  fill: string;
  border: string;
  dashed?: boolean;
}) {
  return (
    <Box
      style={{
        width: 28,
        height: 12,
        borderRadius: 3,
        background: fill,
        border: `1px ${dashed ? 'dashed' : 'solid'} ${border}`,
        boxSizing: 'border-box',
        flexShrink: 0,
      }}
    />
  );
}

function GridLinePreview({ color, alpha }: { color: string; alpha: number }) {
  return (
    <Box style={{ width: 2, height: 14, background: withAlpha(color, alpha), flexShrink: 0 }} />
  );
}

function Item({ preview, children }: { preview: ReactNode; children: ReactNode }) {
  return (
    <Group gap={6} wrap="nowrap" align="center">
      {preview}
      <Text size="xs" c="dimmed">
        {children}
      </Text>
    </Group>
  );
}

function LegendRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Group gap="sm" wrap="nowrap" align="center">
      <Text size="xs" c="dimmed" w={84} style={{ flexShrink: 0 }}>
        {label}
      </Text>
      <Box
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          minHeight: 26,
          paddingInline: 8,
          borderRadius: 4,
          border: '1px solid rgba(255, 255, 255, 0.08)',
          flexWrap: 'wrap',
        }}
      >
        {children}
      </Box>
    </Group>
  );
}

/**
 * The whole key rests on one rule: colour and letter are always the sampleset (Normal, Soft,
 * Drum), and the lane a hit sits in says what it is (hitnormal, whistle, finish, clap).
 */
export default function HitsoundLegendContent() {
  return (
    <Group gap="lg" align="flex-start" wrap="wrap" style={{ rowGap: 'var(--mantine-spacing-xs)' }}>
      <Stack gap="xs">
        <LegendRow label="Sampleset">
          <Item preview={<ChipPreview sampleset="Normal" />}>Normal</Item>
          <Item preview={<ChipPreview sampleset="Soft" />}>Soft</Item>
          <Item preview={<ChipPreview sampleset="Drum" />}>Drum</Item>
        </LegendRow>
        <LegendRow label="Lanes">
          <Item
            preview={
              <Text size="xs" fw={700}>
                H
              </Text>
            }
          >
            Hitnormal
          </Item>
          <Item
            preview={
              <Text size="xs" fw={700}>
                W F C
              </Text>
            }
          >
            Whistle, finish, clap
          </Item>
          <Item preview={<BarPreview color={withAlpha(SOFT, BODY_ALPHA)} />}>Slider body</Item>
          <Item preview={<DotPreview color={SOFT} />}>Slider tick</Item>
        </LegendRow>
      </Stack>

      <Stack gap="xs">
        <LegendRow label="Compared">
          <Item
            preview={
              <AreaPreview
                fill={withAlpha(DIFFERENCE_COLOR, 0.16)}
                border={withAlpha(DIFFERENCE_COLOR, 0.6)}
              />
            }
          >
            Sounds different
          </Item>
          <Item preview={<AreaPreview fill={SAME_AREA_FILL} border={SAME_AREA_BORDER} />}>
            Sounds the same
          </Item>
        </LegendRow>
        <LegendRow label="Background">
          <Item preview={<GridLinePreview color="#ffffff" alpha={0.5} />}>Bar</Item>
          <Item preview={<GridLinePreview color="#ffffff" alpha={0.25} />}>Beat</Item>
          <Item preview={<GridLinePreview color="#4dabf7" alpha={0.6} />}>Snap of the section</Item>
          <Item
            preview={
              <AreaPreview
                fill={withAlpha(NO_ADDITIONS_COLOR, 0.1)}
                border={withAlpha(NO_ADDITIONS_COLOR, 0.5)}
                dashed
              />
            }
          >
            No additions for a long time
          </Item>
        </LegendRow>
      </Stack>
    </Group>
  );
}
