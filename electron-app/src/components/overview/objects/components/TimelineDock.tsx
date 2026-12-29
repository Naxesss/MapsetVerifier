import { Box, Group, Text } from '@mantine/core';
import TimelinePlaybackControls from './TimelinePlaybackControls.tsx';
import TimelineShortcutHints from './TimelineShortcutHints.tsx';
import TimelineZoomControls from './TimelineZoomControls.tsx';
import { LABEL_WIDTH } from '../constants.ts';
import { useTimelineModifierKeys } from '../hooks/useTimelineModifierKeys.ts';
import type { TimelinePlayback } from '../hooks/useTimelinePlayback.ts';
import type { ReactNode } from 'react';

type TimelineDockProps = {
  /** The song's controls; left out when the mapset has no audio to play. */
  playback?: Pick<TimelinePlayback, 'isPlaying' | 'isUnavailable' | 'toggle' | 'setVolume'>;
  /** More controls after the volume, such as the Hitsounds window's mute. */
  playbackExtra?: ReactNode;
  /** The whole song, with the part in view framed. */
  strip: ReactNode;
  /** What clicking does, ahead of the shortcuts. */
  hint?: ReactNode;
  /** Sits right under the rows, joined to them by a line instead of standing apart. */
  attached?: boolean;
};

/**
 * Everything to move through the song, together under a timeline: play, the whole song, zoom, and
 * the shortcuts. The same under the Objects timeline as in the Hitsounds window.
 */
export default function TimelineDock({
  playback,
  playbackExtra,
  strip,
  hint,
  attached = false,
}: TimelineDockProps) {
  const { shiftHeld, ctrlHeld } = useTimelineModifierKeys();

  return (
    // One dark bar, like the rows' name column, so the controls and hints read as one piece.
    <div
      data-stop-timeline-pan="true"
      data-timeline-wheel-ignore="true"
      style={{
        background: 'var(--mantine-color-dark-8)',
        borderRadius: attached
          ? '0 0 var(--mantine-radius-sm) var(--mantine-radius-sm)'
          : 'var(--mantine-radius-sm)',
        borderTop: attached ? '1px solid var(--mantine-color-dark-4)' : undefined,
        position: 'relative',
        zIndex: 13,
      }}
    >
      <Group gap={0} wrap="nowrap" align="center" py={8} pr={14}>
        {/* The song's own controls, next to the whole song, in the name column's width. */}
        <Box w={LABEL_WIDTH} pl={14} pr="xs" style={{ flexShrink: 0 }}>
          {playback ? (
            <TimelinePlaybackControls {...playback} sliderWidth={64} extra={playbackExtra} />
          ) : (
            <Text size="xs" c="dimmed">
              Whole song
            </Text>
          )}
        </Box>
        {strip}
        <Box pl="md" style={{ flexShrink: 0 }}>
          <TimelineZoomControls sliderWidth={140} />
        </Box>
      </Group>
      <Group
        gap="md"
        wrap="wrap"
        align="center"
        py={5}
        pr={14}
        pl={LABEL_WIDTH}
        style={{ borderTop: '1px solid var(--mantine-color-dark-4)' }}
      >
        {hint && (
          <Text size="xs" c="dimmed">
            {hint}
          </Text>
        )}
        <TimelineShortcutHints
          zoomActive={ctrlHeld && !shiftHeld}
          scrollActive={shiftHeld && !ctrlHeld}
        />
      </Group>
    </div>
  );
}
