import { Group, Kbd, List, Modal, Stack, Text } from '@mantine/core';
import HitsoundLegendContent, { ChipPreview } from './HitsoundLegendContent.tsx';
import { useSettings } from '../../../../context/SettingsContext.tsx';
import { CardTitle } from '../../../common/Headings.tsx';

type ObjectsTimelineHelpModalProps = {
  opened: boolean;
  onClose: () => void;
  showHitsoundSection?: boolean;
};

export default function ObjectsTimelineHelpModal({
  opened,
  onClose,
  showHitsoundSection = true,
}: ObjectsTimelineHelpModalProps) {
  const { settings } = useSettings();

  return (
    <Modal opened={opened} onClose={onClose} title="How to use the timeline" size="lg" centered>
      <Stack gap="lg">
        <Stack gap="xs">
          <CardTitle>Navigation</CardTitle>
          <List size="sm" spacing="xs">
            <List.Item>Drag horizontally to pan.</List.Item>
            <List.Item>
              Hold <Kbd size="xs">Shift</Kbd> + scroll to step through timing snap ticks.
            </List.Item>
            <List.Item>
              Hold <Kbd size="xs">Ctrl</Kbd> + scroll to zoom in or out. Holding both keys together
              does nothing.
            </List.Item>
            <List.Item>Drag the grip on a row to reorder difficulties.</List.Item>
            <List.Item>Use the eye icons to show or hide individual rows.</List.Item>
            <List.Item>
              Right-click an object to copy its timestamp or open it in the editor.
            </List.Item>
          </List>
        </Stack>

        {settings.timelineAudioPlayback && (
          <Stack gap="xs">
            <CardTitle>Audio playback</CardTitle>
            <List size="sm" spacing="xs">
              <List.Item>
                Press <Kbd size="xs">Space</Kbd> or the play button to play the song along the
                timeline. While it plays, it can&apos;t be dragged, but <Kbd size="xs">Shift</Kbd> +
                scroll still steps through the song.
              </List.Item>
              <List.Item>Click the time axis to move the cursor there.</List.Item>
              <List.Item>
                Scrolling while paused moves the cursor with you, so playback resumes from where you
                scrolled to.
              </List.Item>
            </List>
          </Stack>
        )}

        <Stack gap="xs">
          <CardTitle>Structure view</CardTitle>
          <Text size="sm" c="dimmed">
            Default view, object shapes, combo colours, breaks, and the timing grid. Change the
            object style from the dropdown.
          </Text>
        </Stack>

        {showHitsoundSection && (
          <>
            <Stack gap="xs">
              <CardTitle>Hitsounds window</CardTitle>
              <Text size="sm" c="dimmed">
                For osu! and osu!catch. Open it with Hitsounds in the header. Each hit is a small
                block in a lane: <strong>the lane says what plays</strong> (Hit for the hitnormal,
                then whistle, finish and clap) and{' '}
                <strong>the colour and letter say the sampleset</strong>.
              </Text>
              <Group gap="md">
                {['Normal', 'Soft', 'Drum'].map((sampleset) => (
                  <Group key={sampleset} gap={6} wrap="nowrap">
                    <ChipPreview sampleset={sampleset} size={16} />
                    <Text size="sm">{sampleset}</Text>
                  </Group>
                ))}
              </Group>
              <List size="sm" spacing="xs">
                <List.Item>
                  The Timing row at the top shows each timing section: its sampleset, custom index,
                  volume, the snap it uses and kiai. The lines behind the rows follow that snap,
                  coloured like the editor.
                </List.Item>
                <List.Item>
                  The bottom lane holds the slider body. A bar in the whistle lane along a slider is
                  its sliderwhistle, and dots are slider ticks.
                </List.Item>
                <List.Item>
                  A pink dashed area marks a long part of the map without whistles, finishes or
                  claps.
                </List.Item>
                <List.Item>
                  The strip at the bottom shows the whole song. Click or drag it to jump; blue dots
                  mark where difficulties sound different.
                </List.Item>
              </List>
            </Stack>

            <Stack gap="xs">
              <CardTitle>Comparing difficulties</CardTitle>
              <List size="sm" spacing="xs">
                <List.Item>
                  Click a name to show all of its lanes. Every other difficulty folds into one short
                  line and is compared with the difficulty in Compare with, by default the hardest
                  one.
                </List.Item>
                <List.Item>
                  Stretches that sound the same as the compared difficulty become one grey area.
                  Hits that sound different get a blue mark, and the number next to a name counts
                  them.
                </List.Item>
                <List.Item>
                  Use the arrow next to a name to open or fold a row. Only differences hides the
                  difficulties that sound the same throughout.
                </List.Item>
                <List.Item>
                  Click a hit to see what every difficulty plays at that moment, in a column on the
                  right, with the sample files it uses. <Kbd size="xs">Esc</Kbd> or the cross closes
                  it.
                </List.Item>
              </List>
            </Stack>

            <Stack gap="xs">
              <CardTitle>Colour key</CardTitle>
              <HitsoundLegendContent />
            </Stack>
          </>
        )}
      </Stack>
    </Modal>
  );
}
