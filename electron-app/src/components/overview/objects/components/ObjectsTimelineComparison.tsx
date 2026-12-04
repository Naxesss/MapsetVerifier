import { Box, Button, Stack, Tooltip } from '@mantine/core';
import { IconWaveSine } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import HitsoundWindow from './hitsounds/HitsoundWindow.tsx';
import ObjectsTimelineComparisonContent from './ObjectsTimelineComparisonContent.tsx';
import ObjectsTimelineHelpButton from './ObjectsTimelineHelpButton.tsx';
import SectionCard from '../../../common/SectionCard.tsx';
import { ROW_HEIGHT } from '../constants.ts';
import {
  TimelineControllerProvider,
  TimelineEdgesProvider,
  TimelineFullViewProvider,
  TimelinePanProvider,
  TimelineViewportProvider,
  useTimelineController,
} from '../context/ObjectsTimelineContext.tsx';
import { DEFAULT_HITSOUND_LAYERS, isHitsoundViewAvailable } from '../hitsoundUtils.ts';
import { useHorizontalScrollPan } from '../hooks/useHorizontalScrollPan.ts';
import { useMeasuredTimelineEdges } from '../hooks/useMeasuredTimelineEdges.ts';
import { useObjectsTimelineController } from '../hooks/useObjectsTimelineController.ts';
import { useTimelineViewportRange } from '../hooks/useTimelineViewportRange.ts';
import type { Mode, ObjectsOverviewDifficulty } from '../../../../Types';
import type { TimelinePanValue } from '../context/types.ts';
import type { ObjectsModeGroup } from '../types.ts';

interface ObjectsTimelineComparisonProps {
  startTimeMs: number;
  endTimeMs: number;
  groupedDifficulties: ObjectsModeGroup[];
  difficulties: ObjectsOverviewDifficulty[];
  selectedMode?: Mode;
  audioUrl?: string;
}

export default function ObjectsTimelineComparison({
  startTimeMs,
  endTimeMs,
  groupedDifficulties,
  difficulties,
  selectedMode,
  audioUrl,
}: ObjectsTimelineComparisonProps) {
  const pan = useHorizontalScrollPan();

  const controller = useObjectsTimelineController({
    startTimeMs,
    endTimeMs,
    groupedDifficulties,
    difficulties,
    selectedMode,
    stopPanning: () => pan.stopDragging(),
  });

  const hitsoundAvailable = isHitsoundViewAvailable(controller.mode.activeMode);

  return (
    <SectionCard
      title="Timeline comparison"
      actions={<ObjectsTimelineHelpButton showHitsoundSection={hitsoundAvailable} />}
    >
      <Stack gap="md">
        <TimelineControllerProvider value={controller}>
          <ObjectsTimelineComparisonBody pan={pan} audioUrl={audioUrl} />
        </TimelineControllerProvider>
      </Stack>
    </SectionCard>
  );
}

function ObjectsTimelineComparisonBody({
  pan,
  audioUrl,
}: {
  pan: TimelinePanValue;
  audioUrl?: string;
}) {
  const controller = useTimelineController();
  const {
    mode: { activeMode },
  } = controller;

  const edges = useMeasuredTimelineEdges(pan.scrollRef);
  const viewport = useTimelineViewportRange(
    pan.scrollRef,
    controller.zoom.timelineWidth,
    edges.originX
  );

  const hitsoundAvailable = isHitsoundViewAvailable(activeMode);
  const [hitsoundsOpen, setHitsoundsOpen] = useState(false);
  const closeHitsounds = useCallback(() => setHitsoundsOpen(false), []);

  useEffect(() => {
    return () => {
      pan.stopDragging();
    };
  }, [pan.stopDragging]);

  const scrollModeExtra = useMemo(
    () => (
      <Tooltip
        label={
          hitsoundAvailable
            ? 'Compare the hitsounds of every difficulty'
            : 'Hitsounds are available for osu! and osu!catch only'
        }
      >
        <Button
          size="xs"
          variant="default"
          leftSection={<IconWaveSine size={14} />}
          disabled={!hitsoundAvailable}
          onClick={() => setHitsoundsOpen(true)}
        >
          Hitsounds
        </Button>
      </Tooltip>
    ),
    [hitsoundAvailable]
  );

  const fullViewValue = useMemo(
    () => ({
      viewMode: 'structure' as const,
      setViewMode: () => {},
      hitsoundLayers: DEFAULT_HITSOUND_LAYERS,
      setHitsoundLayers: () => {},
      rowHeight: ROW_HEIGHT,
    }),
    []
  );

  return (
    <Box pos="relative">
      <TimelineFullViewProvider value={fullViewValue}>
        <TimelinePanProvider value={pan}>
          <TimelineEdgesProvider value={edges}>
            <TimelineViewportProvider value={viewport}>
              <ObjectsTimelineComparisonContent
                showVisibilityControls
                showThemeControls
                showZoomControls
                // The window plays the song itself while it is open.
                audioUrl={hitsoundsOpen ? undefined : audioUrl}
                scrollModeExtra={scrollModeExtra}
              />
            </TimelineViewportProvider>
          </TimelineEdgesProvider>
        </TimelinePanProvider>
      </TimelineFullViewProvider>
      {hitsoundsOpen && <HitsoundWindow onClose={closeHitsounds} audioUrl={audioUrl} />}
    </Box>
  );
}
