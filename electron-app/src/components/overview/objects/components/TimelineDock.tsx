import { Box, Group, Stack, Text } from '@mantine/core';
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
};

/**
 * Everything to move through the song, together under a timeline: play, the whole song, zoom, and
 * the shortcuts. The same under the Objects timeline as in the Hitsounds window.
 */
export default function TimelineDock({ playback, playbackExtra, strip, hint }: TimelineDockProps) {
  const { shiftHeld, ctrlHeld } = useTimelineModifierKeys();

  return (
    <Stack gap={6} data-stop-timeline-pan="true" data-timeline-wheel-ignore="true">
      <Group gap={0} wrap="nowrap" align="center">
        {/* The song's own controls, next to the whole song, in the name column's width. */}
        <Box w={LABEL_WIDTH} px="xs" style={{ flexShrink: 0 }}>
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
      <Group gap="md" wrap="wrap" align="center" pl={LABEL_WIDTH}>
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
    </Stack>
  );
}
