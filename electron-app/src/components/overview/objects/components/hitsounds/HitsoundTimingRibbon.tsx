import { ActionIcon, Box, Group, Text, Tooltip, useMantineTheme } from '@mantine/core';
import { IconPlayerPlayFilled, IconX } from '@tabler/icons-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  DOCK_WIDTH,
  HITSOUND_WINDOW_COLORS,
  RIBBON_HEIGHT,
  SECTION_STRIP_HEIGHT,
} from './hitsoundWindowLayout.ts';
import SamplesetChip from './SamplesetChip.tsx';
import { withAlpha } from '../../../../../utils/color.ts';
import { getSamplesetColor, getSamplesetLetter } from '../../../../../utils/samplesets.ts';
import { AXIS_HEIGHT, LABEL_WIDTH } from '../../constants.ts';
import { useTimelineViewport } from '../../context/ObjectsTimelineContext.tsx';
import { describeBeatPosition } from '../../hitsoundMomentDetails.ts';
import { getHitsoundSnapSections } from '../../hitsoundSnap.ts';
import { TimelineTrack } from '../../horizontalView.tsx';
import { StickyText } from '../../stickyLabels.tsx';
import { formatEditorTimestamp, getTimelineTimeFromX, getTimelineX } from '../../timelineUtils.ts';
import TimelineAxis from '../TimelineAxis.tsx';
import type { ObjectsOverviewDifficulty } from '../../../../../Types';

const CLICK_MAX_DRAG_PX = 3;
const TOOLTIP_OPEN_DELAY_MS = 400;

/** The name column's part of the ribbon. Apart, as it stays the same on every zoom step. */
const RibbonLegend = memo(function RibbonLegend() {
  const theme = useMantineTheme();
  return (
    <Box
      data-stop-timeline-pan="true"
      style={{
        position: 'sticky',
        left: 0,
        zIndex: 3,
        flex: `0 0 ${LABEL_WIDTH}px`,
        display: 'flex',
        flexDirection: 'column',
        cursor: 'default',
        paddingLeft: 14,
        paddingRight: theme.spacing.xs,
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
  );
});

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
  axisIntervalMs: number;
  selectedMomentMs: number | null;
  onSeek?: (timeMs: number) => void;
  onPlayMoment?: (timeMs: number) => void;
  onCloseMoment: () => void;
}) {
  const durationMs = Math.max(1, endTimeMs - startTimeMs);
  const toX = (timeMs: number) => getTimelineX(timeMs, startTimeMs, durationMs, timelineWidth);
  // The window the rows keep drawn: it only moves every few hundred pixels, not every frame.
  const viewport = useTimelineViewport();

  const sections = useMemo(
    () => (difficulty ? getHitsoundSnapSections(difficulty) : []),
    [difficulty]
  );
  const shownSections = sections.filter(
    (section) =>
      toX(section.endTimeMs) > viewport.startX && toX(section.startTimeMs) < viewport.endX
  );

  const theme = useMantineTheme();
  // A drag across the axis pans the view; only a click that stays put jumps there.
  const mouseDownXRef = useRef(0);

  // One tooltip for every section, over the one hovered: one each made every zoom step slower.
  type Hover = { left: number; width: number; label: string; atWidth: number };
  const [hover, setHovered] = useState<Hover | null>(null);
  // A zoom moves the sections, so a tooltip from before it would point at the wrong place.
  const hovered = hover?.atWidth === timelineWidth ? hover : null;
  const hoverTimerRef = useRef(0);
  const showHover = (next: Omit<Hover, 'atWidth'>) => {
    window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(
      () => setHovered({ ...next, atWidth: timelineWidth }),
      TOOLTIP_OPEN_DELAY_MS
    );
  };
  const hideHover = () => {
    window.clearTimeout(hoverTimerRef.current);
    setHovered(null);
  };
  useEffect(() => () => window.clearTimeout(hoverTimerRef.current), []);

  return (
    <Box
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 5,
        display: 'flex',
        width: '100%',
        height: RIBBON_HEIGHT,
        background: theme.colors.dark[8],
        // The rounded top of the block the rows and the dock join, with a line above the rows.
        borderRadius: `${theme.radius.sm} ${theme.radius.sm} 0 0`,
        borderBottom: `1px solid ${theme.colors.dark[4]}`,
        boxSizing: 'border-box',
        overflow: 'clip',
      }}
    >
      <RibbonLegend />
      {/* The visible part; the axis and sections inside slide with the view. */}
      <Box
        style={{
          flex: '1 1 auto',
          minWidth: 0,
          position: 'relative',
          overflow: 'clip',
        }}
      >
        <TimelineTrack
          style={{
            position: 'absolute',
            top: 0,
            left: -LABEL_WIDTH,
            width: contentWidth,
            height: RIBBON_HEIGHT,
          }}
        >
          <Box
            style={{
              position: 'absolute',
              top: 0,
              left: originX,
              width: timelineWidth,
              height: RIBBON_HEIGHT,
            }}
          >
            <Box
              onMouseDown={(event) => {
                mouseDownXRef.current = event.clientX;
              }}
              onClick={(event) => {
                if (
                  !onSeek ||
                  Math.abs(event.clientX - mouseDownXRef.current) > CLICK_MAX_DRAG_PX
                ) {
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
                visibleStartX={viewport.startX}
                visibleEndX={viewport.endX}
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
                .join(' ');
              const label = `${section.sampleset} ${details}${section.kiai ? ' kiai' : ''}`;
              return (
                <div
                  key={section.startTimeMs}
                  onMouseEnter={() => showHover({ left, width, label })}
                  onMouseLeave={hideHover}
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
                    // Stays at the left of the view while the section runs on, so the sampleset and
                    // volume are still in sight long after the section started.
                    <StickyText
                      stickLeft={LABEL_WIDTH + 8}
                      placement={`${left}:${width}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <span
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
                      </span>
                      <span style={{ fontWeight: 700, color: '#ffffff' }}>{section.sampleset}</span>
                      <span>{details}</span>
                      {/* In the same line as the rest, so a short section clips it instead of overlapping. */}
                      {section.kiai && (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 800,
                            color: '#fab005',
                            letterSpacing: '0.06em',
                          }}
                        >
                          KIAI
                        </span>
                      )}
                    </StickyText>
                  )}
                </div>
              );
            })}
            {hovered && (
              <Tooltip label={hovered.label} opened>
                <div
                  style={{
                    position: 'absolute',
                    left: hovered.left,
                    width: hovered.width,
                    top: AXIS_HEIGHT + 4,
                    height: SECTION_STRIP_HEIGHT,
                    pointerEvents: 'none',
                  }}
                />
              </Tooltip>
            )}
          </Box>
        </TimelineTrack>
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
            <Text size="sm" fw={700} style={{ fontVariantNumeric: 'tabular-nums' }}>
              {formatEditorTimestamp(selectedMomentMs)}
            </Text>
            <Text fz={11} c={HITSOUND_WINDOW_COLORS.dimmed} truncate>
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
