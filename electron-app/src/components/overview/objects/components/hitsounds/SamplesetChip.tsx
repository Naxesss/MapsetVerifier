import { Box } from '@mantine/core';
import { getSamplesetColor, getSamplesetLetter } from '../../hitsoundUtils.ts';
import { CHIP_TEXT_COLOR } from '../../timelineHitsoundLanes.ts';

/** A small copy of one hit as the lanes draw it: the colour and letter are its sampleset. */
export default function SamplesetChip({
  sampleset,
  size = 14,
}: {
  sampleset: string;
  size?: number;
}) {
  return (
    <Box
      style={{
        width: size,
        height: size - 2,
        borderRadius: 3,
        background: getSamplesetColor(sampleset),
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
