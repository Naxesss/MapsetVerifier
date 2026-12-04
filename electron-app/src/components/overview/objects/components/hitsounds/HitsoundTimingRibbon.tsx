import { ActionIcon, Box, Group, Text, Tooltip, useMantineTheme } from '@mantine/core';
import { IconPlayerPlayFilled, IconX } from '@tabler/icons-react';
import { memo, useMemo } from 'react';
import { DOCK_WIDTH, RIBBON_HEIGHT, SECTION_STRIP_HEIGHT } from './hitsoundWindowLayout.ts';
import SamplesetChip from './SamplesetChip.tsx';
import { withAlpha } from '../../../../../utils/color.ts';
import { getSamplesetColor, getSamplesetLetter } from '../../../../../utils/samplesets.ts';
import { AXIS_HEIGHT, LABEL_WIDTH } from '../../constants.ts';
import { describeBeatPosition } from '../../hitsoundMomentDetails.ts';
import { getHitsoundSnapSections } from '../../hitsoundSnap.ts';
import { formatEditorTimestamp, getTimelineTimeFromX, getTimelineX } from '../../timelineUtils.ts';
import TimelineAxis from '../TimelineAxis.tsx';
import type { ObjectsOverviewDifficulty } from '../../../../../Types';

/**
 * The rows above the difficulties: the same time axis as the Objects timeline, and under it one
 * block per stretch with its own sound (sampleset, index, volume, snapping, kiai). At the right,
 * the head of the moment column when a moment is picked.
 */
function HitsoundTimingRibbon({
  difficulty,
  contentWidth,
  originX,
  timelineWidth,
  startTimeMs,
  endTimeMs,
  visibleStartMs,
  visibleEndMs,
  axisIntervalMs,
  selectedMomentMs,
  onSeek,
  onPlayMoment,
  onCloseMoment,
}: {
  difficulty: ObjectsOverviewDifficulty | null;
  contentWidth: number;
  originX: number;
  timelineWidth: number;
  startTimeMs: number;
  endTimeMs: number;
  visibleStartMs: number;
  visibleEndMs: number;
  axisIntervalMs: number;
  selectedMomentMs: number | null;
  onSeek?: (timeMs: number) => void;
  onPlayMoment?: (timeMs: number) => void;
  onCloseMoment: () => void;
}) {
  const durationMs = Math.max(1, endTimeMs - startTimeMs);
  const toX = (timeMs: number) => getTimelineX(timeMs, startTimeMs, durationMs, timelineWidth);
  const marginMs = visibleEndMs - visibleStartMs;

  const sections = useMemo(
    () => (difficulty ? getHitsoundSnapSections(difficulty) : []),
    [difficulty]
  );
  const shownSections = sections.filter(
    (section) =>
      section.endTimeMs > visibleStartMs - marginMs && section.startTimeMs < visibleEndMs + marginMs
  );

  const theme = useMantineTheme();

  return (
    <Box
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 5,
        display: 'flex',
        width: contentWidth,
        height: RIBBON_HEIGHT,
        background: theme.colors.dark[8],
      }}
    >
      <Box
        style={{
          position: 'sticky',
          left: 0,
          zIndex: 3,
          flex: `0 0 ${LABEL_WIDTH}px`,
          display: 'flex',
          flexDirection: 'column',
          paddingInline: theme.spacing.xs,
          boxSizing: 'border-box',
          background: theme.colors.dark[8],
          borderRight: `1px solid ${theme.colors.dark[4]}`,
        }}
      >
        {/* The one key the rows need: the colour and letter of a hit are its sampleset. */}
        <Group gap="sm" wrap="nowrap" align="center" style={{ height: AXIS_HEIGHT }}>
          {['Normal', 'Soft', 'Drum'].map((sampleset) => (
            <Group key={sampleset} gap={4} wrap="nowrap" align="center">
              <SamplesetChip sampleset={sampleset} />
              <Text size="xs" c="dimmed">
                {sampleset}
              </Text>
            </Group>
          ))}
        </Group>
        <Box style={{ display: 'flex', alignItems: 'center', flex: 1 }}>
          <Text size="xs" c="dimmed" lh="16px">
            Timing sections
          </Text>
        </Box>
      </Box>
      <Box style={{ flex: `0 0 ${originX - LABEL_WIDTH}px` }} />
      <Box style={{ position: 'relative', flex: `0 0 ${timelineWidth}px`, height: RIBBON_HEIGHT }}>
        <Box
          onClick={(event) => {
            if (!onSeek) {
              return;
            }
            const localX = event.clientX - event.currentTarget.getBoundingClientRect().left;
            onSeek(getTimelineTimeFromX(localX, startTimeMs, durationMs, timelineWidth));
          }}
          style={{ cursor: onSeek ? 'pointer' : undefined }}
        >
          <TimelineAxis
            startTimeMs={startTimeMs}
            endTimeMs={endTimeMs}
            width={timelineWidth}
            tickIntervalMs={axisIntervalMs}
            linePosition="bottom"
          />
        </Box>
        {shownSections.map((section) => {
          const left = toX(section.startTimeMs);
          const width = Math.max(0, toX(section.endTimeMs) - left - 3);
          const color = getSamplesetColor(section.sampleset);
          const details = [
            section.customIndex > 1 ? `#${section.customIndex}` : null,
            section.volume !== null ? `${section.volume}%` : null,
            `1/${section.divisor}`,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <Tooltip
              key={section.startTimeMs}
              label={`${section.sampleset}, ${details}${section.kiai ? ', kiai' : ''}`}
              openDelay={400}
            >
              <Box
                style={{
                  position: 'absolute',
                  left,
                  width,
                  top: AXIS_HEIGHT + 4,
                  height: SECTION_STRIP_HEIGHT,
                  boxSizing: 'border-box',
                  borderRadius: theme.radius.sm,
                  background: withAlpha(color, 0.1),
                  boxShadow: `inset 0 2px 0 ${color}`,
                  fontSize: 11,
                  color: theme.colors.dark[1],
                  padding: width > 24 ? '0 8px' : 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  // Clips without becoming a scroll area, so the name inside can stick to the view.
                  overflow: 'clip',
                }}
              >
                {width > 24 && (
                  <Box
                    component="span"
                    style={{
                      // Stays at the left of the view while the section runs on, so the sampleset
                      // and volume are still in sight long after the section started.
                      position: 'sticky',
                      left: LABEL_WIDTH + 8,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Box
                      component="span"
                      style={{
                        width: 14,
                        height: 12,
                        borderRadius: 3,
                        flexShrink: 0,
                        background: color,
                        color: '#161D28',
                        fontSize: 9,
                        fontWeight: 800,
                        lineHeight: '12px',
                        textAlign: 'center',
                      }}
                    >
                      {getSamplesetLetter(section.sampleset)}
                    </Box>
                    <Box component="span" style={{ fontWeight: 700, color: '#ffffff' }}>
                      {section.sampleset}
                    </Box>
                    <Box component="span">{details}</Box>
                    {/* In the same line as the rest, so a short section clips it instead of overlapping. */}
                    {section.kiai && (
                      <Box
                        component="span"
                        style={{
                          fontSize: 10,
                          fontWeight: 800,
                          color: '#fab005',
                          letterSpacing: '0.06em',
                        }}
                      >
                        KIAI
                      </Box>
                    )}
                  </Box>
                )}
              </Box>
            </Tooltip>
          );
        })}
      </Box>
      {selectedMomentMs !== null && (
        <Box
          data-stop-timeline-pan="true"
          style={{
            position: 'sticky',
            right: 0,
            zIndex: 3,
            flex: `0 0 ${DOCK_WIDTH}px`,
            marginLeft: -DOCK_WIDTH,
            boxSizing: 'border-box',
            padding: '8px 8px 0 12px',
            background: theme.colors.dark[7],
            border: `1px solid ${theme.colors.dark[4]}`,
            borderBottom: 'none',
            borderRadius: `${theme.radius.sm} 0 0 0`,
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 6,
            cursor: 'default',
          }}
        >
          <Box style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <Text size="sm" fw={600} ff="monospace">
              {formatEditorTimestamp(selectedMomentMs)}
            </Text>
            <Text size="xs" c="dimmed" truncate>
              {difficulty ? describeBeatPosition(difficulty, selectedMomentMs) : ''}
            </Text>
          </Box>
          <Box style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
            {onPlayMoment && (
              <Tooltip label="Play the song from here">
                <ActionIcon
                  size={22}
                  variant="default"
                  aria-label="Play the song from here"
                  onClick={() => onPlayMoment(selectedMomentMs)}
                >
                  <IconPlayerPlayFilled size={10} />
                </ActionIcon>
              </Tooltip>
            )}
            <Tooltip label="Close (Esc)">
              <ActionIcon
                size={22}
                variant="default"
                aria-label="Close the moment column"
                onClick={onCloseMoment}
              >
                <IconX size={10} />
              </ActionIcon>
            </Tooltip>
          </Box>
        </Box>
      )}
    </Box>
  );
}

export default memo(HitsoundTimingRibbon);
