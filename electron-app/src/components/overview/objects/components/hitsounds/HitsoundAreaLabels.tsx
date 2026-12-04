import { Box } from '@mantine/core';
import { memo } from 'react';
import { LABEL_WIDTH } from '../../constants.ts';
import {
  useTimelineFullView,
  useTimelineScale,
  useTimelineViewport,
} from '../../context/ObjectsTimelineContext.tsx';
import {
  getHitsoundAreaLabels,
  NO_ADDITIONS_TEXT,
  SAME_AREA_TEXT,
} from '../../timelineHitsoundLanes.ts';
import { getTimelineX } from '../../timelineUtils.ts';
import type { ObjectsOverviewDifficulty } from '../../../../../Types';
import type { HitsoundRowKind } from '../../context/HitsoundCompareContext.tsx';
import type { HitsoundRowComparison } from '../../hitsoundComparison.ts';

const TONE_COLORS = { same: SAME_AREA_TEXT, gap: NO_ADDITIONS_TEXT } as const;

/**
 * The names of a row's areas, over its drawing. Each name sticks to the left edge of the view
 * while its area runs on, so a long stretch still says what it is once its start has scrolled by.
 */
function HitsoundAreaLabels({
  difficulty,
  kind,
  comparison,
}: {
  difficulty: ObjectsOverviewDifficulty;
  kind: HitsoundRowKind;
  comparison: HitsoundRowComparison | null;
}) {
  const { startTimeMs, endTimeMs, timelineWidth } = useTimelineScale();
  const { startX, endX } = useTimelineViewport();
  const { hitsoundLayers } = useTimelineFullView();
  const durationMs = Math.max(1, endTimeMs - startTimeMs);

  const labels = getHitsoundAreaLabels({
    kind,
    comparison,
    gapPeriods: difficulty.hitsoundGapPeriods ?? [],
    showGaps: hitsoundLayers.gaps,
    toX: (timeMs) => getTimelineX(timeMs, startTimeMs, durationMs, timelineWidth),
    visibleStartX: startX,
    visibleEndX: endX,
  });

  return (
    <>
      {labels.map((label) => (
        <Box
          key={label.key}
          aria-hidden
          style={{
            position: 'absolute',
            left: label.left,
            width: label.width,
            top: label.top,
            height: label.height,
            display: 'flex',
            alignItems: 'center',
            paddingInline: 8,
            boxSizing: 'border-box',
            // Clips without becoming a scroll area, so the name inside can still stick to the view.
            overflow: 'clip',
            pointerEvents: 'none',
          }}
        >
          <Box
            component="span"
            style={{
              position: 'sticky',
              left: LABEL_WIDTH + 8,
              fontSize: 10,
              fontWeight: 600,
              lineHeight: 1,
              whiteSpace: 'nowrap',
              color: TONE_COLORS[label.tone],
            }}
          >
            {label.text}
          </Box>
        </Box>
      ))}
    </>
  );
}

export default memo(HitsoundAreaLabels);
