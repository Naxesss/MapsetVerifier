import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ActionIcon, Box, Flex, Group, Stack, Text, useMantineTheme } from '@mantine/core';
import { IconEye, IconEyeOff, IconGripVertical } from '@tabler/icons-react';
import { memo } from 'react';
import TimelineRow from './TimelineRow.tsx';
import { withAlpha } from '../../../../utils/color.ts';
import { getModeAccentColor, normalizeMode } from '../../../../utils/gameMode';
import GameModeIcon from '../../../icons/GameModeIcon.tsx';
import {
  HIDDEN_ROW_HEIGHT,
  HIDDEN_ROW_VERTICAL_PADDING,
  LABEL_WIDTH,
  TIMELINE_VIEW_MODE_TRANSITION_EASING,
  TIMELINE_VIEW_MODE_TRANSITION_MS,
} from '../constants.ts';
import {
  useTimelineDisplay,
  useTimelineEdges,
  useTimelineScale,
  useTimelineVisibility,
} from '../context/ObjectsTimelineContext.tsx';
import { TimelineTrack } from '../horizontalView.tsx';
import type { ObjectsOverviewDifficulty } from '../../../../Types';

interface SortableTimelineDifficultyRowProps {
  difficulty: ObjectsOverviewDifficulty;
  difficultyKey: string;
  isVisible: boolean;
  contentWidth: number;
  /** Whether there are other rows to move this one between. */
  canReorder: boolean;
}

function SortableTimelineDifficultyRow({
  difficulty,
  difficultyKey,
  isVisible,
  contentWidth,
  canReorder,
}: SortableTimelineDifficultyRowProps) {
  const theme = useMantineTheme();
  const { timelineWidth } = useTimelineScale();
  const { originX } = useTimelineEdges();
  const { rowHeight } = useTimelineDisplay();
  const { toggleDifficultyVisibility } = useTimelineVisibility();
  const visibleRowHeight = isVisible ? rowHeight : HIDDEN_ROW_HEIGHT;
  const rowHeightTransition = `height ${TIMELINE_VIEW_MODE_TRANSITION_MS}ms ${TIMELINE_VIEW_MODE_TRANSITION_EASING}`;
  const dropIndicatorColor = theme.colors.blue[4];
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
  } = useSortable({
    id: difficultyKey,
    transition: {
      duration: 120,
      easing: 'cubic-bezier(0.2, 0, 0, 1)',
    },
  });

  return (
    <div
      ref={setNodeRef}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'stretch',
        width: '100%',
        height: visibleRowHeight,
        // The list around the rows has the rounded corners and the lines between them.
        overflow: 'clip',
        outline: isOver ? `1px solid ${withAlpha(dropIndicatorColor, 0.75)}` : undefined,
        outlineOffset: -1,
        background: isOver
          ? `linear-gradient(${withAlpha(dropIndicatorColor, 0.08)}, ${withAlpha(dropIndicatorColor, 0.08)}), var(--mantine-color-body)`
          : 'var(--mantine-color-body)',
        opacity: isDragging ? 0.78 : 1,
        zIndex: isDragging ? 10 : undefined,
        transform: CSS.Transform.toString(transform),
        transition: [transition, rowHeightTransition].filter(Boolean).join(', '),
      }}
    >
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          alignItems: 'center',
          flex: `0 0 ${LABEL_WIDTH}px`,
          // Lines the grip up with the count above and the play button below.
          paddingLeft: 14,
          paddingRight: theme.spacing.xs,
          background: isVisible ? theme.colors.dark[8] : theme.colors.dark[7],
          borderRight: `1px solid ${theme.colors.dark[4]}`,
          boxShadow: '8px 0 16px rgba(0, 0, 0, 0.18)',
          boxSizing: 'border-box',
          overflow: 'hidden',
        }}
      >
        <Flex align="center" gap="sm" style={{ width: '100%', minWidth: 0, overflow: 'hidden' }}>
          {/* Nothing to reorder with a single difficulty. */}
          {canReorder && (
            <Box
              ref={setActivatorNodeRef}
              aria-label={`Reorder ${difficulty.version}`}
              data-stop-timeline-pan="true"
              {...attributes}
              {...listeners}
              style={{
                flex: '0 0 auto',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 16,
                height: 22,
                borderRadius: theme.radius.sm,
                // Quiet, like the other secondary marks, so the name reads first.
                color: theme.colors.dark[2],
                cursor: isDragging ? 'grabbing' : 'grab',
              }}
            >
              <IconGripVertical size={16} />
            </Box>
          )}
          <Group
            gap="sm"
            wrap="nowrap"
            style={{
              flex: 1,
              minWidth: 0,
              maxWidth: '100%',
              overflow: 'hidden',
              opacity: isVisible ? 1 : 0.7,
            }}
          >
            <GameModeIcon
              mode={normalizeMode(difficulty.mode)}
              size={18}
              starRating={difficulty.starRating}
              color={getModeAccentColor(normalizeMode(difficulty.mode))}
            />
            {/* The mode is already in the icon and the page's mode control, so the name gets both
                lines of the row instead of being cut off after one. */}
            <Stack gap={0} style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
              <Text
                fw={600}
                size="sm"
                lh={1.2}
                lineClamp={isVisible ? 2 : 1}
                title={difficulty.version}
                style={{ width: '100%', minWidth: 0, overflowWrap: 'anywhere' }}
              >
                {difficulty.version}
              </Text>
              {!isVisible && (
                <Text size="xs" c="dimmed">
                  Hidden
                </Text>
              )}
            </Stack>
          </Group>
          <ActionIcon
            variant="subtle"
            color={isVisible ? 'blue' : 'gray'}
            aria-label={isVisible ? `Hide ${difficulty.version}` : `Show ${difficulty.version}`}
            data-stop-timeline-pan="true"
            onMouseDown={(event) => event.stopPropagation()}
            onClick={() => toggleDifficultyVisibility(difficulty)}
            style={{ flex: '0 0 auto' }}
          >
            {isVisible ? <IconEye size={16} /> : <IconEyeOff size={16} />}
          </ActionIcon>
        </Flex>
      </div>
      {/* The visible part of the row; the drawing inside slides with the view. */}
      <div
        style={{
          flex: '1 1 auto',
          minWidth: 0,
          position: 'relative',
          overflow: 'clip',
          transition: rowHeightTransition,
        }}
      >
        {isVisible ? (
          <TimelineTrack
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: -LABEL_WIDTH,
              width: contentWidth,
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: originX,
                width: timelineWidth,
                overflow: 'hidden',
                // Where the song starts and ends.
                borderInline: `1px solid ${theme.colors.dark[4]}`,
                boxSizing: 'border-box',
              }}
            >
              <TimelineRow difficulty={difficulty} height={visibleRowHeight} />
            </div>
          </TimelineTrack>
        ) : (
          // Stays in sight, so the hidden row reads as hidden wherever the view is.
          <Flex h="100%" px="sm" py={HIDDEN_ROW_VERTICAL_PADDING} align="center">
            <Text size="xs" c="dimmed" lh={1.2}>
              Timeline hidden for this difficulty.
            </Text>
          </Flex>
        )}
      </div>
    </div>
  );
}

export default memo(SortableTimelineDifficultyRow);
