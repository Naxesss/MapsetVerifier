import {
  Badge,
  Box,
  Button,
  Group,
  Paper,
  ScrollArea,
  Stack,
  Switch,
  Text,
  Tooltip,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconAdjustments } from '@tabler/icons-react';
import { useMemo } from 'react';
import MinorChecksFilterModal from './MinorChecksFilterModal';
import { SettingsRow, SettingsSection, SettingsSubRows } from './SettingsSection';
import { useDocumentation } from '../../context/DocumentationContext';
import { useSettings } from '../../context/SettingsContext';
import { dedupeDocumentationChecksById } from '../documentation/filterDocumentationChecks';
import { useDocumentationChecks } from '../documentation/hooks/useDocumentationChecks';
import MinorIcon from '../icons/MinorIcon';

export default function CheckSettingsSection() {
  const { settings, setSettings } = useSettings();
  const { status: docsStatus } = useDocumentation();
  const { allChecks } = useDocumentationChecks();
  const [minorFilterOpened, { open: openMinorFilterModal, close: closeMinorFilterModal }] =
    useDisclosure(false);

  const minorChecks = useMemo(
    () =>
      dedupeDocumentationChecksById(allChecks.filter((check) => check.outcomes.includes('Minor'))),
    [allChecks]
  );

  const hiddenMinorChecks = useMemo(() => {
    const checksById = new Map(minorChecks.map((check) => [check.id, check]));
    return settings.hiddenMinorCheckIds.map((id) => ({
      id,
      check: checksById.get(id),
    }));
  }, [minorChecks, settings.hiddenMinorCheckIds]);

  return (
    <>
      <SettingsSection
        icon={<IconAdjustments size={28} />}
        title="Checks"
        description="Controls how check results are displayed and how check runs are compared."
      >
        <SettingsRow
          title={
            <Group gap="xs" align="center" wrap="nowrap">
              <MinorIcon size={16} />
              Show negligible issues
            </Group>
          }
          description="Includes negligible issues on the Checks page."
          control={
            <Switch
              checked={settings.showMinor}
              onChange={(e) => {
                const checked = e.currentTarget.checked;
                setSettings((prev) => ({ ...prev, showMinor: checked }));
              }}
            />
          }
        />
        {settings.showMinor && (
          <SettingsSubRows>
            <SettingsRow
              title="Negligible check filter"
              description={`${hiddenMinorChecks.length} of ${minorChecks.length} checks disabled.`}
              control={
                <Tooltip label="Loading check catalogue…" disabled={docsStatus === 'success'}>
                  <Box>
                    <Button
                      size="sm"
                      variant="light"
                      disabled={docsStatus !== 'success'}
                      onClick={openMinorFilterModal}
                    >
                      Disable negligible checks
                    </Button>
                  </Box>
                </Tooltip>
              }
            />
            <Paper withBorder radius="md" p="sm">
              {hiddenMinorChecks.length === 0 ? (
                <Text size="sm" c="dimmed">
                  No negligible checks are currently disabled.
                </Text>
              ) : (
                <ScrollArea.Autosize mah={180} offsetScrollbars type="auto" scrollbars="y">
                  <Stack gap="xs">
                    {hiddenMinorChecks.map(({ id, check }) => (
                      <Group key={id} gap="xs" wrap="nowrap" align="flex-start">
                        <Badge color="gray">#{id}</Badge>
                        <Stack gap="2xs" style={{ minWidth: 0 }}>
                          <Text size="sm" lineClamp={2}>
                            {check?.description ?? 'Unknown check'}
                          </Text>
                          {check?.category && (
                            <Text size="xs" c="dimmed">
                              {check.category}
                            </Text>
                          )}
                        </Stack>
                      </Group>
                    ))}
                  </Stack>
                </ScrollArea.Autosize>
              )}
            </Paper>
          </SettingsSubRows>
        )}
        <SettingsRow
          title="Display issue details"
          description="Opens a details drawer when you click a check issue."
          control={
            <Switch
              checked={settings.displayIssueDetails}
              onChange={(e) => {
                const checked = e.currentTarget.checked;
                setSettings((prev) => ({ ...prev, displayIssueDetails: checked }));
              }}
            />
          }
        />
        <SettingsRow
          title="Use difficulty names from corresponding game modes"
          description="Shows mode-specific difficulty names where available."
          control={
            <Switch
              checked={settings.showGamemodeDifficultyNames}
              onChange={(e) => {
                const checked = e.currentTarget.checked;
                setSettings((prev) => ({
                  ...prev,
                  showGamemodeDifficultyNames: checked,
                }));
              }}
            />
          }
        />
        <SettingsRow
          title="Remember interpreted difficulty levels"
          description={`Keeps the levels you choose under "Interpreted as" for each mapset, even after switching mapsets or restarting.`}
          control={
            <Switch
              checked={settings.persistDifficultyOverrides}
              onChange={(e) => {
                const checked = e.currentTarget.checked;
                setSettings((prev) => ({
                  ...prev,
                  persistDifficultyOverrides: checked,
                }));
              }}
            />
          }
        />
        <SettingsRow
          title="Open Checks when switching mapsets"
          description="Goes to the Checks page after you select another mapset."
          control={
            <Switch
              checked={settings.goToChecksOnMapsetSwitch}
              onChange={(e) => {
                const checked = e.currentTarget.checked;
                setSettings((prev) => ({
                  ...prev,
                  goToChecksOnMapsetSwitch: checked,
                }));
              }}
            />
          }
        />
        <SettingsRow
          title="Automatically create a snapshot when checks are run"
          description="Stores a snapshot before each check run so the Snapshots page can compare changes over time."
          control={
            <Switch
              checked={settings.autoCreateSnapshotOnCheckRun}
              onChange={(e) => {
                const checked = e.currentTarget.checked;
                setSettings((prev) => ({
                  ...prev,
                  autoCreateSnapshotOnCheckRun: checked,
                }));
              }}
            />
          }
        />
        <SettingsRow
          title="Show check changes since last run"
          description="Shows what changed since the previous check run at the top of the Checks page."
          control={
            <Switch
              checked={settings.showCheckRunDelta}
              onChange={(e) => {
                const checked = e.currentTarget.checked;
                setSettings((prev) => ({ ...prev, showCheckRunDelta: checked }));
              }}
            />
          }
        />
        {settings.showCheckRunDelta && (
          <SettingsSubRows>
            <SettingsRow
              title="Include unchanged issues"
              description="Adds an Unchanged tab next to New, Resolved, Worsened and Improved."
              control={
                <Switch
                  checked={settings.checkRunDeltaShowUnchanged}
                  onChange={(e) => {
                    const checked = e.currentTarget.checked;
                    setSettings((prev) => ({
                      ...prev,
                      checkRunDeltaShowUnchanged: checked,
                    }));
                  }}
                />
              }
            />
          </SettingsSubRows>
        )}
      </SettingsSection>
      <MinorChecksFilterModal opened={minorFilterOpened} onClose={closeMinorFilterModal} />
    </>
  );
}
