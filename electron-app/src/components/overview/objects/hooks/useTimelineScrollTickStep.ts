import { useSettings } from '../../../../context/SettingsContext.tsx';

/** How many timing ticks Shift + scroll moves, which is a setting shared by every timeline. */
export function useTimelineScrollTickStep() {
  const { settings } = useSettings();
  return { tickStep: settings.timelineScrollTickStep };
}
