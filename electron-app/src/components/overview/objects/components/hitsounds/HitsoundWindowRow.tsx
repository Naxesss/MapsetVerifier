import {
  ActionIcon,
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
} from './hitsoundWindowLayout.ts';
import { getModeAccentColor, normalizeMode } from '../../../../../utils/gameMode';
import GameModeIcon from '../../../../icons/GameModeIcon.tsx';
import { LABEL_WIDTH } from '../../constants.ts';
import { useHitsoundCompare, type HitsoundRowKind } from '../../context/HitsoundCompareContext.tsx';
import { useTimelineEdges, useTimelineScale } from '../../context/ObjectsTimelineContext.tsx';
import { TimelineTrack } from '../../horizontalView.tsx';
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

/** Catch never plays a slider's slide, only its ticks (the big droplets). */
const CATCH_BODY_LANE_NAME = 'Ticks';

/** Room the lane names take at the right of the name column. */
const LANE_NAME_WIDTH: Record<HitsoundRowKind, number> = { lanes: 44, compact: 12, line: 0 };

/** The lane names, lined up with the lanes of the row (the row's border puts them 1 px lower). */
function LaneNames({ kind, isCatch }: { kind: HitsoundRowKind; isCatch: boolean }) {
  if (kind === 'line') {
    return null;
  }
  const layout = getHitsoundLaneLayout(kind);
  return (
    <div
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
          {kind !== 'lanes' ? short : lane === 'body' && isCatch ? CATCH_BODY_LANE_NAME : full}
        </Text>
      ))}
    </div>
  );
}

/**
 * The name, note and lane names of a row. Apart from the row, as it stays the same while the row
 * redraws on every zoom step.
 */
const RowNameColumn = memo(function RowNameColumn({
  difficulty,
  difficultyKey,
  kind,
  note,
  noteColor,
}: {
  difficulty: ObjectsOverviewDifficulty;
  difficultyKey: string;
  kind: HitsoundRowKind;
  note: string;
  noteColor: string | undefined;
}) {
  const theme = useMantineTheme();
  const compare = useHitsoundCompare();
  const isFocus = kind === 'lanes';
  const mode = normalizeMode(difficulty.mode);
  // Folded rows keep a short name to two lines, like the Objects timeline; taller rows also fit the note.
  const nameLines = kind === 'compact' ? 1 : 2;

  return (
    <div
      data-stop-timeline-pan="true"
      style={{
        position: 'sticky',
        left: 0,
        zIndex: 3,
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        flex: `0 0 ${LABEL_WIDTH}px`,
        // Room between the selected row's line and its icon, the same in every row so nothing
        // shifts when another one is picked.
        paddingLeft: 14,
        paddingRight: theme.spacing.xs,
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
      <Tooltip label="Compare with this one" disabled={isFocus} openDelay={500} position="right">
        <UnstyledButton
          onClick={() => compare?.selectDifficulty(difficultyKey)}
          aria-label={isFocus ? difficulty.version : `Compare with ${difficulty.version}`}
          style={{
            flex: '1 1 auto',
            minWidth: 0,
            height: '100%',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Group gap="sm" wrap="nowrap" style={{ width: '100%', minWidth: 0, overflow: 'hidden' }}>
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
      <LaneNames kind={kind} isCatch={difficulty.mode === 'Catch'} />
    </div>
  );
});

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

  const note = isReference
    ? 'Compared with'
    : kind !== 'line' && referenceName
      ? count === 0
        ? `Same as ${referenceName}`
        : countLabel
      : '';
  const noteColor = isReference || count > 0 ? COLORS.difference : undefined;

  return (
    <div
      style={{
        // The row in focus stays on screen while the others scroll past it, so on a small
        // window it is never scrolled away under the folded rows.
        position: isFocus ? 'sticky' : 'relative',
        top: isFocus ? RIBBON_HEIGHT : undefined,
        bottom: isFocus ? 0 : undefined,
        zIndex: isFocus ? 4 : undefined,
        display: 'flex',
        alignItems: 'stretch',
        width: '100%',
        height,
        // The list around the rows draws the lines between them.
        overflow: 'clip',
        // Held in place, it keeps a line above and below over the rows scrolling under it.
        boxShadow: isFocus
          ? `0 -1px 0 ${theme.colors.dark[4]}, 0 1px 0 ${theme.colors.dark[4]}`
          : undefined,
        background: 'var(--mantine-color-body)',
      }}
    >
      <RowNameColumn
        difficulty={difficulty}
        difficultyKey={difficultyKey}
        kind={kind}
        note={note}
        noteColor={noteColor}
      />
      {/* The visible part of the row; the drawing inside slides with the view. */}
      <div style={{ flex: '1 1 auto', minWidth: 0, position: 'relative', overflow: 'clip' }}>
        <TimelineTrack
          style={{
            position: 'absolute',
            top: 0,
            left: -LABEL_WIDTH,
            width: contentWidth,
            height: height,
          }}
        >
          <div
            style={{
              height: height,
              position: 'absolute',
              top: 0,
              left: originX,
              width: timelineWidth,
              // Clips without becoming a scroll area, so the area names inside can stick to the view.
              overflow: 'clip',
              // Where the song starts and ends.
              borderInline: `1px solid ${theme.colors.dark[4]}`,
              boxSizing: 'border-box',
              // Keeps the row's own marks under the columns at either side.
              isolation: 'isolate',
            }}
          >
            <TimelineRow difficulty={difficulty} height={height} />
            <HitsoundAreaLabels difficulty={difficulty} kind={kind} comparison={comparison} />
          </div>
        </TimelineTrack>
      </div>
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
    </div>
  );
}

export default memo(HitsoundWindowRow);
