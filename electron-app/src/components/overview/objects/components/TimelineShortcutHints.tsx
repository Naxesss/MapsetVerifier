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
  return (
    <Text
      size="xs"
      c={active ? 'primary.2' : 'dimmed'}
      fw={active ? 700 : undefined}
      style={{ whiteSpace: 'nowrap', transition: 'color 0.12s ease' }}
    >
      <Kbd size="xs">{keys}</Kbd> + scroll {children}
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
