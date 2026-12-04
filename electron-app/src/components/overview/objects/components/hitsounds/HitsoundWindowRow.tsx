import {
  ActionIcon,
  Box,
  Group,
  Stack,
  Text,
  Tooltip,
  UnstyledButton,
  useMantineTheme,
} from '@mantine/core';
import { IconChevronDown } from '@tabler/icons-react';
import { memo } from 'react';
import HitsoundAreaLabels from './HitsoundAreaLabels.tsx';
import HitsoundMomentCell from './HitsoundMomentCell.tsx';
import {
  DOCK_WIDTH,
  HITSOUND_WINDOW_COLORS as COLORS,
  RIBBON_HEIGHT,
  ROW_GAP,
} from './hitsoundWindowLayout.ts';
import { getModeAccentColor, normalizeMode } from '../../../../../utils/gameMode';
import GameModeIcon from '../../../../icons/GameModeIcon.tsx';
import { LABEL_WIDTH } from '../../constants.ts';
import { useHitsoundCompare, type HitsoundRowKind } from '../../context/HitsoundCompareContext.tsx';
import { useTimelineEdges, useTimelineScale } from '../../context/ObjectsTimelineContext.tsx';
import { getHitsoundLaneLayout, HITSOUND_ROW_HEIGHTS } from '../../timelineHitsoundLanes.ts';
import TimelineRow from '../TimelineRow.tsx';
import type { ObjectsOverviewDifficulty } from '../../../../../Types';

const LANE_NAMES = [
  { lane: 'hit', full: 'Hit', short: '' },
  { lane: 'W', full: 'Whistle', short: 'W' },
  { lane: 'F', full: 'Finish', short: 'F' },
  { lane: 'C', full: 'Clap', short: 'C' },
  { lane: 'body', full: 'Slider', short: '' },
] as const;

/** Room the lane names take at the right of the name column. */
const LANE_NAME_WIDTH: Record<HitsoundRowKind, number> = { lanes: 44, compact: 12, line: 0 };

/** The lane names, lined up with the lanes of the row (the row's border puts them 1 px lower). */
function LaneNames({ kind }: { kind: HitsoundRowKind }) {
  if (kind === 'line') {
    return null;
  }
  const layout = getHitsoundLaneLayout(kind);
  return (
    <Box
      aria-hidden
      style={{ position: 'relative', flex: `0 0 ${LANE_NAME_WIDTH[kind]}px`, height: '100%' }}
    >
      {LANE_NAMES.map(({ lane, full, short }) => (
        <Text
          key={lane}
          component="span"
          fz={kind === 'lanes' ? 10 : 8}
          c="dimmed"
          style={{
            position: 'absolute',
            right: 0,
            top: layout.laneY[lane],
            height: layout.chipHeight + 2,
            lineHeight: `${layout.chipHeight + 2}px`,
          }}
        >
          {kind === 'lanes' ? full : short}
        </Text>
      ))}
    </Box>
  );
}

/** One difficulty in the hitsound window, built like a row of the Objects timeline. */
function HitsoundWindowRow({
  difficulty,
  difficultyKey,
  contentWidth,
}: {
  difficulty: ObjectsOverviewDifficulty;
  difficultyKey: string;
  contentWidth: number;
}) {
  const theme = useMantineTheme();
  const compare = useHitsoundCompare();
  const { timelineWidth } = useTimelineScale();
  const { originX } = useTimelineEdges();
  const kind = compare?.getRowKind(difficultyKey) ?? 'line';
  const height = HITSOUND_ROW_HEIGHTS[kind];
  const isFocus = kind === 'lanes';
  const isReference = compare?.compareKey === difficultyKey;
  const comparison = compare?.getComparison(difficultyKey) ?? null;
  const count = comparison ? comparison.differenceTimes.length + comparison.extraTimes.length : 0;
  const referenceName = compare?.referenceDifficulty?.version ?? null;
  const countLabel = `${count} ${count === 1 ? 'difference' : 'differences'}`;
  const mode = normalizeMode(difficulty.mode);

  const note = isReference
    ? 'Compared with'
    : kind !== 'line' && referenceName
      ? count === 0
        ? `Same as ${referenceName}`
        : countLabel
      : '';
  const noteColor = isReference || count > 0 ? COLORS.difference : undefined;
  // Folded rows keep a short name to two lines, like the Objects timeline; taller rows also fit the note.
  const nameLines = kind === 'compact' ? 1 : 2;

  return (
    <Box
      style={{
        // The row in focus stays on screen while the others scroll past it, so on a small
        // window it is never scrolled away under the folded rows.
        position: isFocus ? 'sticky' : 'relative',
        top: isFocus ? RIBBON_HEIGHT : undefined,
        bottom: isFocus ? 0 : undefined,
        zIndex: isFocus ? 4 : undefined,
        display: 'flex',
        alignItems: 'stretch',
        width: contentWidth,
        minWidth: contentWidth,
        height,
        borderRadius: theme.radius.sm,
        // Covers the rows scrolling under it, gaps included.
        boxShadow: isFocus ? `0 0 0 ${ROW_GAP}px var(--mantine-color-dark-7)` : undefined,
        background: isFocus ? 'var(--mantine-color-dark-7)' : undefined,
      }}
    >
      <Box
        data-stop-timeline-pan="true"
        style={{
          position: 'sticky',
          left: 0,
          zIndex: 3,
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          flex: `0 0 ${LABEL_WIDTH}px`,
          height,
          paddingInline: theme.spacing.xs,
          background: theme.colors.dark[8],
          borderRight: `1px solid ${theme.colors.dark[4]}`,
          boxShadow: isFocus
            ? `inset 3px 0 0 ${COLORS.focusAccent}, 8px 0 16px rgba(0, 0, 0, 0.18)`
            : '8px 0 16px rgba(0, 0, 0, 0.18)',
          boxSizing: 'border-box',
          overflow: 'hidden',
          cursor: 'default',
        }}
      >
        <Tooltip label="Show all lanes" disabled={isFocus} openDelay={500} position="right">
          <UnstyledButton
            onClick={() => compare?.setFocusKey(difficultyKey)}
            aria-label={isFocus ? difficulty.version : `Show all lanes of ${difficulty.version}`}
            style={{
              flex: '1 1 auto',
              minWidth: 0,
              height: '100%',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <Group
              gap="sm"
              wrap="nowrap"
              style={{ width: '100%', minWidth: 0, overflow: 'hidden' }}
            >
              <GameModeIcon
                mode={mode}
                size={18}
                starRating={difficulty.starRating}
                color={getModeAccentColor(mode)}
              />
              <Stack gap={0} style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
                <Text
                  fw={600}
                  size="sm"
                  lh={1.2}
                  lineClamp={nameLines}
                  title={difficulty.version}
                  style={{ width: '100%', minWidth: 0, overflowWrap: 'anywhere' }}
                >
                  {difficulty.version}
                </Text>
                {note && (
                  <Text size="xs" c={noteColor ?? 'dimmed'} lh={1.3} truncate>
                    {note}
                  </Text>
                )}
              </Stack>
            </Group>
          </UnstyledButton>
        </Tooltip>
        {kind === 'line' && count > 0 && (
          <Tooltip label={`${countLabel} from ${referenceName}`}>
            <Box
              aria-label={countLabel}
              style={{
                fontSize: 10,
                fontWeight: 800,
                color: theme.colors.dark[8],
                background: COLORS.difference,
                borderRadius: 8,
                padding: '0 5px',
                lineHeight: '15px',
                flexShrink: 0,
              }}
            >
              {count}
            </Box>
          </Tooltip>
        )}
        {!isFocus && (
          <Tooltip label={kind === 'compact' ? 'Fold' : 'Open'} openDelay={300}>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="sm"
              aria-expanded={kind === 'compact'}
              aria-label={
                kind === 'compact' ? `Fold ${difficulty.version}` : `Open ${difficulty.version}`
              }
              onClick={() => compare?.toggleExpanded(difficultyKey)}
              style={{ flex: '0 0 auto' }}
            >
              <IconChevronDown
                size={14}
                style={{ transform: kind === 'compact' ? undefined : 'rotate(-90deg)' }}
              />
            </ActionIcon>
          </Tooltip>
        )}
        <LaneNames kind={kind} />
      </Box>
      <Box style={{ flex: `0 0 ${originX - LABEL_WIDTH}px` }} />
      <Box
        h={height}
        style={{
          flex: `0 0 ${timelineWidth}px`,
          minWidth: timelineWidth,
          width: timelineWidth,
          position: 'relative',
          borderRadius: theme.radius.sm,
          // Clips without becoming a scroll area, so the area names inside can stick to the view.
          overflow: 'clip',
          border: `1px solid ${theme.colors.dark[4]}`,
          boxSizing: 'border-box',
          // Keeps the row's own marks under the sticky columns.
          isolation: 'isolate',
        }}
      >
        <TimelineRow difficulty={difficulty} height={height - 2} />
        <HitsoundAreaLabels difficulty={difficulty} kind={kind} comparison={comparison} />
      </Box>
      {compare?.selectedMomentMs != null && (
        <HitsoundMomentCell
          difficulty={difficulty}
          reference={compare.referenceDifficulty}
          timeMs={compare.selectedMomentMs}
          kind={kind}
          height={height}
          width={DOCK_WIDTH}
        />
      )}
    </Box>
  );
}

export default memo(HitsoundWindowRow);
