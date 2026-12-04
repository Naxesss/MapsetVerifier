/**
 * Sampleset colours shared by every hitsound picture (the Snapshots hitsound grid and the Overview
 * hitsound timeline), so a sampleset looks the same everywhere: normal plain, soft cool, drum warm.
 */
export const SAMPLESET_COLORS = {
  Normal: '#A3ADBD',
  Soft: '#4FD1C5',
  Drum: '#FF922B',
} as const;

export type SamplesetName = keyof typeof SAMPLESET_COLORS;

/** Colour for a sampleset name as the API sends it; anything unknown (Auto, None) reads as normal. */
export function getSamplesetColor(sampleset: string | null | undefined): string {
  return SAMPLESET_COLORS[sampleset as SamplesetName] ?? SAMPLESET_COLORS.Normal;
}

/** One letter per sampleset, the same N / S / D the editor and the Snapshots grid use. */
export function getSamplesetLetter(sampleset: string | null | undefined): string {
  return (sampleset || 'Normal').charAt(0).toUpperCase();
}
