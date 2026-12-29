import { Text, useMantineTheme } from '@mantine/core';
import { useRef, type MouseEvent as ReactMouseEvent } from 'react';
import { AXIS_HEIGHT, LABEL_WIDTH } from '../constants.ts';
import TimelineAxis from './TimelineAxis.tsx';
import {
  useTimelineEdges,
  useTimelineScale,
  useTimelineViewport,
} from '../context/ObjectsTimelineContext.tsx';
import { TimelineTrack } from '../horizontalView.tsx';
import { getTimelineTimeFromX } from '../timelineUtils.ts';

interface TimelineAxisRowProps {
  contentWidth: number;
  onSeek?: (timeMs: number) => void;
  /** Shown in the name column, such as how many difficulties there are. */
  label?: string;
}

const CLICK_MAX_DRAG_PX = 3;

/**
 * The times above the rows. It stays at the top of the page while the rows scroll under it, and
 * slides sideways with them.
 */
export default function TimelineAxisRow({ contentWidth, onSeek, label }: TimelineAxisRowProps) {
  const theme = useMantineTheme();
  const { startTimeMs, endTimeMs, timelineWidth, tickIntervalMs } = useTimelineScale();
  const { originX } = useTimelineEdges();
  const viewport = useTimelineViewport();
  const mouseDownXRef = useRef(0);

  const handleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!onSeek || Math.abs(event.clientX - mouseDownXRef.current) > CLICK_MAX_DRAG_PX) {
      return;
    }

    const localX = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const durationMs = Math.max(1, endTimeMs - startTimeMs);
    onSeek(getTimelineTimeFromX(localX, startTimeMs, durationMs, timelineWidth));
  };

  return (
    <div
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 5,
        display: 'flex',
        // The band plus its bottom line, so the line sits under the times, not over them.
        height: AXIS_HEIGHT + 1,
        // One dark band across, like the top of the Hitsounds window, and the rounded top of the
        // block the rows and the dock join.
        background: theme.colors.dark[8],
        borderRadius: `${theme.radius.sm} ${theme.radius.sm} 0 0`,
        // One line along the whole bottom, under the names and the times alike.
        borderBottom: `1px solid ${theme.colors.dark[4]}`,
      }}
    >
      <div
        style={{
          flex: `0 0 ${LABEL_WIDTH}px`,
          display: 'flex',
          alignItems: 'center',
          height: AXIS_HEIGHT,
          paddingLeft: 14,
          paddingRight: theme.spacing.xs,
          borderRight: `1px solid ${theme.colors.dark[4]}`,
          boxSizing: 'border-box',
        }}
      >
        {label && (
          <Text size="xs" c="dimmed" truncate>
            {label}
          </Text>
        )}
      </div>
      {/* The visible part; the axis inside slides with the view. */}
      <div style={{ flex: '1 1 auto', minWidth: 0, position: 'relative', overflow: 'clip' }}>
        <TimelineTrack
          style={{
            position: 'absolute',
            top: 0,
            left: -LABEL_WIDTH,
            width: contentWidth,
            height: AXIS_HEIGHT,
          }}
        >
          <div
            onMouseDown={(event) => {
              mouseDownXRef.current = event.clientX;
            }}
            onClick={handleClick}
            style={{
              position: 'absolute',
              top: 0,
              left: originX,
              width: timelineWidth,
              height: AXIS_HEIGHT,
              cursor: onSeek ? 'pointer' : undefined,
            }}
          >
            <TimelineAxis
              startTimeMs={startTimeMs}
              endTimeMs={endTimeMs}
              width={timelineWidth}
              tickIntervalMs={tickIntervalMs}
              linePosition="bottom"
              showLine={false}
              visibleStartX={viewport.startX}
              visibleEndX={viewport.endX}
            />
          </div>
        </TimelineTrack>
      </div>
    </div>
  );
}
