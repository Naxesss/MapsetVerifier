import { Box, useMantineTheme } from '@mantine/core';
import { AXIS_HEIGHT } from '../constants.ts';
import { formatTime, getAlignedTimelineLineX } from '../timelineUtils.ts';

interface TimelineAxisProps {
  startTimeMs: number;
  endTimeMs: number;
  width: number;
  tickIntervalMs: number;
  linePosition: 'top' | 'bottom';
  /** Leave the line out when the edge it sits on already has one; the ticks then reach the edge. */
  showLine?: boolean;
  /** Only the ticks between these (in px along the axis) are drawn, when given. */
  visibleStartX?: number;
  visibleEndX?: number;
}

/** Room for a label that sits half outside the drawn part. */
const LABEL_OVERHANG_PX = 40;

export default function TimelineAxis({
  startTimeMs,
  endTimeMs,
  width,
  tickIntervalMs,
  linePosition,
  showLine = true,
  visibleStartX = -Infinity,
  visibleEndX = Infinity,
}: TimelineAxisProps) {
  const theme = useMantineTheme();
  const durationMs = Math.max(1, endTimeMs - startTimeMs);
  // Zoomed in, the whole song has thousands of ticks; only those near the view are drawn.
  const fromMs =
    startTimeMs +
    (Math.max(0, visibleStartX - LABEL_OVERHANG_PX) / Math.max(1, width)) * durationMs;
  const toMs = startTimeMs + ((visibleEndX + LABEL_OVERHANG_PX) / Math.max(1, width)) * durationMs;
  const firstTickMs = Math.ceil(Math.max(startTimeMs, fromMs) / tickIntervalMs) * tickIntervalMs;
  const lastTickMs = Math.min(endTimeMs, toMs);
  const ticks: number[] = [];
  const inset = showLine ? 1.5 : 0;
  const lineY = linePosition === 'bottom' ? AXIS_HEIGHT - inset : inset;
  const tickEndY = linePosition === 'bottom' ? lineY - 8 : lineY + 8;
  const labelY = linePosition === 'bottom' ? 11 : AXIS_HEIGHT - 9;

  for (let tick = firstTickMs; tick <= lastTickMs; tick += tickIntervalMs) {
    ticks.push(tick);
  }

  return (
    <Box style={{ position: 'relative', width, height: AXIS_HEIGHT }}>
      <svg width={width} height={AXIS_HEIGHT} style={{ display: 'block' }}>
        {showLine && (
          <line
            x1={0}
            y1={lineY}
            x2={width}
            y2={lineY}
            stroke={theme.colors.dark[4]}
            strokeWidth={1}
          />
        )}
        {ticks.map((tick) => {
          const x = getAlignedTimelineLineX(tick, startTimeMs, durationMs, width);
          return (
            <g key={tick}>
              <line
                x1={x}
                y1={lineY}
                x2={x}
                y2={tickEndY}
                stroke={theme.colors.dark[3]}
                strokeWidth={1}
              />
              <text
                x={x}
                y={labelY}
                fill={theme.colors.dark[2]}
                fontSize="10"
                textAnchor="middle"
                dominantBaseline="middle"
                fontFamily={theme.fontFamily}
              >
                {formatTime(tick)}
              </text>
            </g>
          );
        })}
      </svg>
    </Box>
  );
}
