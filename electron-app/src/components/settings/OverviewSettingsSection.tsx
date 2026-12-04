import { SegmentedControl, Switch } from '@mantine/core';
import { IconChartAreaLine } from '@tabler/icons-react';
import { SettingsRow, SettingsSection } from './SettingsSection';
import { useSettings } from '../../context/SettingsContext';
import {
  TIMELINE_SCROLL_TICK_STEP_OPTIONS,
  type TimelineScrollTickStep,
} from '../overview/objects/constants';
import type { DifficultyStrainDisplayMode } from '../../context/SettingsContext';

const DISPLAY_MODE_OPTIONS: { value: DifficultyStrainDisplayMode; label: string }[] = [
  { value: 'strainOnly', label: 'Strain' },
  { value: 'starRatingOnly', label: 'Star rating' },
  { value: 'both', label: 'Both' },
];

export default function OverviewSettingsSection() {
  const { settings, setSettings } = useSettings();

  return (
    <SettingsSection
      icon={<IconChartAreaLine size={28} />}
      title="Overview"
      description="Controls what's displayed on the beatmap overview page."
    >
      <SettingsRow
        title="Star rating chart"
        description="Whether the star rating chart on the Difficulty tab shows the cumulative line, the difficulty strain overlay, or both, by default."
        control={
          <SegmentedControl
            data={DISPLAY_MODE_OPTIONS}
            value={settings.difficultyStrainDisplayMode}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                difficultyStrainDisplayMode: value as DifficultyStrainDisplayMode,
              }))
            }
          />
        }
      />
      <SettingsRow
        title="Timeline audio playback"
        description="Lets you play the song along the Objects timeline."
        control={
          <Switch
            aria-label="Timeline audio playback"
            checked={settings.timelineAudioPlayback}
            onChange={(event) => {
              const checked = event.currentTarget.checked;
              setSettings((prev) => ({ ...prev, timelineAudioPlayback: checked }));
            }}
          />
        }
      />
      <SettingsRow
        title="Timeline scroll step"
        description="How many timing ticks Shift + scroll moves along the Objects timeline and the Hitsounds window."
        control={
          <SegmentedControl
            aria-label="Timeline scroll step"
            data={TIMELINE_SCROLL_TICK_STEP_OPTIONS.map((step) => ({
              value: String(step),
              label: String(step),
            }))}
            value={String(settings.timelineScrollTickStep)}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                timelineScrollTickStep: Number(value) as TimelineScrollTickStep,
              }))
            }
          />
        }
      />
    </SettingsSection>
  );
}
