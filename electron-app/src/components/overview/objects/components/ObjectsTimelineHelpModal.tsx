import { Kbd, List, Modal } from '@mantine/core';
import { useSettings } from '../../../../context/SettingsContext.tsx';

type ObjectsTimelineHelpModalProps = {
  opened: boolean;
  onClose: () => void;
};

/** Short on purpose: the screen should mostly speak for itself, this is only the hidden parts. */
export default function ObjectsTimelineHelpModal({
  opened,
  onClose,
}: ObjectsTimelineHelpModalProps) {
  const { settings } = useSettings();

  return (
    <Modal opened={opened} onClose={onClose} title="Timeline" size="md" centered>
      <List size="sm" spacing={6}>
        <List.Item>Drag to move through the song.</List.Item>
        <List.Item>
          <Kbd size="xs">Ctrl</Kbd> + scroll zooms, <Kbd size="xs">Shift</Kbd> + scroll steps
          through the beats.
        </List.Item>
        {settings.timelineAudioPlayback && (
          <List.Item>
            <Kbd size="xs">Space</Kbd> plays and pauses. Click the time axis to jump there.
          </List.Item>
        )}
        <List.Item>Right-click an object to copy its time or open it in the editor.</List.Item>
      </List>
    </Modal>
  );
}
