import { Group, Kbd, Text } from '@mantine/core';
import type { ReactNode } from 'react';

interface TimelineShortcutHintsProps {
  zoomActive: boolean;
  scrollActive: boolean;
}

/** One shortcut, dimmed at rest and in the primary colour while its key is held. */
export function Hint({
  active,
  keys,
  children,
}: {
  active: boolean;
  keys: string;
  children: ReactNode;
}) {
  // A hidden bold copy holds the width, so lighting one up never pushes the next one along.
  return (
    <Text
      component="span"
      size="xs"
      c={active ? 'primary.2' : 'dimmed'}
      style={{ display: 'inline-grid', whiteSpace: 'nowrap', transition: 'color 0.12s ease' }}
    >
      <span style={{ gridArea: '1 / 1', fontWeight: active ? 700 : undefined }}>
        <Kbd size="xs">{keys}</Kbd> + scroll {children}
      </span>
      <span aria-hidden style={{ gridArea: '1 / 1', fontWeight: 700, visibility: 'hidden' }}>
        <Kbd size="xs">{keys}</Kbd> + scroll {children}
      </span>
    </Text>
  );
}

/**
 * The timeline's scroll shortcuts as a line of text rather than buttons, with the one whose key is
 * held lit up. How far a step goes is a setting.
 */
export default function TimelineShortcutHints({
  zoomActive,
  scrollActive,
}: TimelineShortcutHintsProps) {
  return (
    <Group gap="md" wrap="wrap" align="center">
      <Hint active={zoomActive} keys="Ctrl">
        zooms
      </Hint>
      <Hint active={scrollActive} keys="Shift">
        steps through the beats
      </Hint>
    </Group>
  );
}
