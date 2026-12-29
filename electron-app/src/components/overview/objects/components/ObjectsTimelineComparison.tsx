import { ActionIcon, Box, Button, Select, Tooltip } from '@mantine/core';
import { IconEye, IconEyeOff, IconWaveSine } from '@tabler/icons-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import {
  HorizontalViewProvider,
  TimelineHorizontalView,
  type HorizontalScroller,
} from '../horizontalView.tsx';
import {
  parseTimelineThemeVariant,
  TIMELINE_THEME_VARIANT_OPTIONS,
} from '../timelineTheme/selection.ts';
import { getDifficultyKey } from '../timelineUtils.ts';
import type { Mode, ObjectsOverviewDifficulty } from '../../../../Types';
import type { TimelinePanValue } from '../context/types.ts';
import type { Playhead } from '../playhead.ts';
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
  // The rows slide sideways rather than scroll, as in the Hitsounds window: everything that moves
  // the view sideways moves this instead.
  const [view] = useState(() => new TimelineHorizontalView());
  const horizontalRef = useMemo<React.RefObject<HorizontalScroller | null>>(
    () => ({ current: view }),
    [view]
  );
  const pan = useHorizontalScrollPan(horizontalRef);

  const controller = useObjectsTimelineController({
    startTimeMs,
    endTimeMs,
    groupedDifficulties,
    difficulties,
    selectedMode,
    stopPanning: () => pan.stopDragging(),
  });

  return (
    <TimelineControllerProvider value={controller}>
      <HorizontalViewProvider value={view}>
        <ObjectsTimelineComparisonBody
          view={view}
          horizontalRef={horizontalRef}
          pan={pan}
          audioUrl={audioUrl}
        />
      </HorizontalViewProvider>
    </TimelineControllerProvider>
  );
}

function ObjectsTimelineComparisonBody({
  view,
  horizontalRef,
  pan,
  audioUrl,
}: {
  view: TimelineHorizontalView;
  horizontalRef: React.RefObject<HorizontalScroller | null>;
  pan: TimelinePanValue;
  audioUrl?: string;
}) {
  const controller = useTimelineController();
  const {
    mode: { activeMode },
  } = controller;

  useLayoutEffect(() => {
    view.setElement(pan.scrollRef.current);
    return () => view.setElement(null);
  }, [pan.scrollRef, view]);
  useEffect(() => () => view.dispose(), [view]);

  const edges = useMeasuredTimelineEdges(pan.scrollRef);
  const viewport = useTimelineViewportRange(
    pan.scrollRef,
    controller.zoom.timelineWidth,
    edges.originX,
    horizontalRef
  );

  // The song's place is handed between the two, so switching keeps the same moment (and keeps
  // playing if it was).
  const objectsPlayheadRef = useRef<(() => Playhead) | null>(null);
  const [handoff, setHandoff] = useState<Playhead | null>(null);
  const [hitsoundsOpen, setHitsoundsOpen] = useState(false);
  const openHitsounds = useCallback(() => {
    setHandoff(objectsPlayheadRef.current?.() ?? null);
    setHitsoundsOpen(true);
  }, []);
  const closeHitsounds = useCallback((playhead: Playhead) => {
    setHandoff(playhead);
    setHitsoundsOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      pan.stopDragging();
    };
  }, [pan.stopDragging]);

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
    <SectionCard
      title="Timeline comparison"
      actions={
        <TimelineHeaderControls
          hitsoundAvailable={isHitsoundViewAvailable(activeMode)}
          onOpenHitsounds={openHitsounds}
        />
      }
    >
      <Box pos="relative">
        <TimelineFullViewProvider value={fullViewValue}>
          <TimelinePanProvider value={pan}>
            <TimelineEdgesProvider value={edges}>
              <TimelineViewportProvider value={viewport}>
                <ObjectsTimelineComparisonContent
                  // The window plays the song itself while it is open.
                  audioUrl={hitsoundsOpen ? undefined : audioUrl}
                  playheadRef={objectsPlayheadRef}
                  startAt={hitsoundsOpen ? null : handoff}
                />
              </TimelineViewportProvider>
            </TimelineEdgesProvider>
          </TimelinePanProvider>
        </TimelineFullViewProvider>
        {hitsoundsOpen && (
          <HitsoundWindow onClose={closeHitsounds} audioUrl={audioUrl} startAt={handoff} />
        )}
      </Box>
    </SectionCard>
  );
}

/** Next to the card's title: the Hitsounds window, which difficulties show, and their look. */
function TimelineHeaderControls({
  hitsoundAvailable,
  onOpenHitsounds,
}: {
  hitsoundAvailable: boolean;
  onOpenHitsounds: () => void;
}) {
  const {
    rows: { orderedDifficulties },
    visibility: { visibilityByDifficulty, setManyVisible },
    display: { timelineThemeVariant, setTimelineThemeVariant },
  } = useTimelineController();

  const visibleCount = orderedDifficulties.filter(
    (difficulty) => visibilityByDifficulty[getDifficultyKey(difficulty)] !== false
  ).length;
  const noDifficulties = orderedDifficulties.length === 0;
  const allVisible = !noDifficulties && visibleCount === orderedDifficulties.length;
  const allHidden = !noDifficulties && visibleCount === 0;

  return (
    <>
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
          onClick={onOpenHitsounds}
        >
          Hitsounds
        </Button>
      </Tooltip>
      <Tooltip label="Show all difficulties">
        <ActionIcon
          variant="default"
          aria-label="Show all difficulties"
          disabled={noDifficulties || allVisible}
          onClick={() => setManyVisible(orderedDifficulties, true)}
        >
          <IconEye size={16} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label="Hide all difficulties">
        <ActionIcon
          variant="default"
          aria-label="Hide all difficulties"
          disabled={noDifficulties || allHidden}
          onClick={() => setManyVisible(orderedDifficulties, false)}
        >
          <IconEyeOff size={16} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label="Timeline object style">
        <Select
          aria-label="Timeline object style"
          size="xs"
          w={108}
          data={TIMELINE_THEME_VARIANT_OPTIONS}
          value={timelineThemeVariant}
          allowDeselect={false}
          comboboxProps={{ withinPortal: true }}
          onChange={(value) => setTimelineThemeVariant(parseTimelineThemeVariant(value))}
        />
      </Tooltip>
      <ObjectsTimelineHelpButton />
    </>
  );
}
