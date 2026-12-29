import { ActionIcon, Box, Group, Slider, Tooltip } from '@mantine/core';
import { IconPlayerPauseFilled, IconPlayerPlayFilled, IconVolume } from '@tabler/icons-react';
import { memo, useEffect, useState, type ReactNode } from 'react';
import { useSettings } from '../../../../context/SettingsContext.tsx';
import type { TimelinePlayback } from '../hooks/useTimelinePlayback.ts';

type TimelinePlaybackControlsProps = Pick<
  TimelinePlayback,
  'isPlaying' | 'isUnavailable' | 'toggle' | 'setVolume'
> & {
  /** Key that also plays and pauses, named in the tooltip; null when there is none. */
  shortcut?: string | null;
  /** Tooltip on the play button when the audio can't be played. */
  unavailableLabel?: string;
  sliderWidth?: number;
  /** More controls after the volume, such as the Hitsounds window's mute. */
  extra?: ReactNode;
};

function TimelinePlaybackControls({
  isPlaying,
  isUnavailable,
  toggle,
  setVolume,
  shortcut = 'Space',
  unavailableLabel = "This mapset's audio can't be played",
  sliderWidth = 96,
  extra,
}: TimelinePlaybackControlsProps) {
  const { settings, setSettings } = useSettings();
  const savedVolume = settings.timelineAudioVolume;
  // Only the audio follows the drag. Saving is left for the release, as settings re-render the app.
  const [draggedVolume, setDraggedVolume] = useState<number | null>(null);

  useEffect(() => {
    setVolume(savedVolume);
  }, [savedVolume, setVolume]);

  const label = isPlaying ? 'Pause' : 'Play';

  return (
    <Group gap="xs" wrap="nowrap" align="center">
      <Tooltip
        label={isUnavailable ? unavailableLabel : shortcut ? `${label} (${shortcut})` : label}
      >
        <ActionIcon variant="filled" aria-label={label} disabled={isUnavailable} onClick={toggle}>
          {isPlaying ? <IconPlayerPauseFilled size={14} /> : <IconPlayerPlayFilled size={14} />}
        </ActionIcon>
      </Tooltip>
      <IconVolume size={16} color="var(--mantine-color-dimmed)" aria-hidden />
      <Box w={sliderWidth}>
        <Slider
          aria-label="Audio volume"
          size="sm"
          min={0}
          max={100}
          step={1}
          value={draggedVolume ?? savedVolume}
          label={(value) => `${value}%`}
          onChange={(value) => {
            setDraggedVolume(value);
            setVolume(value);
          }}
          onChangeEnd={(value) => {
            setDraggedVolume(null);
            setSettings((prev) => ({ ...prev, timelineAudioVolume: value }));
          }}
        />
      </Box>
      {extra}
    </Group>
  );
}

export default memo(TimelinePlaybackControls);
