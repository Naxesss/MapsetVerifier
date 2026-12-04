import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  compareDifficultyHitsounds,
  getDifficultyHitsounds,
  type HitsoundRowComparison,
} from '../hitsoundComparison.ts';
import { getDifficultyKey } from '../timelineUtils.ts';
import type { ObjectsOverviewDifficulty } from '../../../../Types';

/**
 * "lanes" is the difficulty in focus at full size, "compact" another one opened next to it, and
 * "line" folds a difficulty into one short row.
 */
export type HitsoundRowKind = 'lanes' | 'compact' | 'line';

export type HitsoundCompareValue = {
  /** The difficulty the others are compared with, or null to compare nothing. */
  compareKey: string | null;
  setCompareKey: (key: string | null) => void;
  referenceDifficulty: ObjectsOverviewDifficulty | null;
  /** The difficulty shown at full size. */
  focusKey: string | null;
  setFocusKey: (key: string) => void;
  onlyDifferences: boolean;
  setOnlyDifferences: (value: boolean) => void;
  getRowKind: (key: string) => HitsoundRowKind;
  toggleExpanded: (key: string) => void;
  /** Null for the compared difficulty itself, and for every row when nothing is compared. */
  getComparison: (key: string) => HitsoundRowComparison | null;
  isRowShown: (key: string) => boolean;
  selectedMomentMs: number | null;
  setSelectedMomentMs: (timeMs: number | null) => void;
};

const HitsoundCompareContext = createContext<HitsoundCompareValue | null>(null);

export function HitsoundCompareProvider({
  value,
  children,
}: {
  value: HitsoundCompareValue | null;
  children: ReactNode;
}) {
  return (
    <HitsoundCompareContext.Provider value={value}>{children}</HitsoundCompareContext.Provider>
  );
}

/** Null outside the hitsound window. */
export function useHitsoundCompare(): HitsoundCompareValue | null {
  return useContext(HitsoundCompareContext);
}

/** Hitsounds are usually copied down from the hardest difficulty, so that is compared by default. */
function pickDefaultReference(difficulties: ObjectsOverviewDifficulty[]): string | null {
  let best: ObjectsOverviewDifficulty | null = null;
  for (const difficulty of difficulties) {
    if (!best || (difficulty.starRating ?? 0) > (best.starRating ?? 0)) {
      best = difficulty;
    }
  }
  return best ? getDifficultyKey(best) : null;
}

export function useHitsoundCompareState(
  difficulties: ObjectsOverviewDifficulty[],
  enabled: boolean
): HitsoundCompareValue | null {
  // Undefined until picked, so the defaults follow the difficulties that are shown.
  const [compareChoice, setCompareChoice] = useState<string | null | undefined>(undefined);
  const [focusChoice, setFocusChoice] = useState<string | undefined>(undefined);
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [selectedMomentMs, setSelectedMomentMs] = useState<number | null>(null);

  // Esc closes the moment column, like the other popups of the app.
  useEffect(() => {
    if (!enabled || selectedMomentMs === null) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setSelectedMomentMs(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [enabled, selectedMomentMs]);

  const keys = useMemo(() => new Set(difficulties.map(getDifficultyKey)), [difficulties]);
  // A difficulty alone in its mode has nothing to be compared with.
  const compareKey =
    difficulties.length < 2
      ? null
      : compareChoice === undefined || (compareChoice !== null && !keys.has(compareChoice))
        ? pickDefaultReference(difficulties)
        : compareChoice;
  const focusKey =
    focusChoice !== undefined && keys.has(focusChoice)
      ? focusChoice
      : (compareKey ?? pickDefaultReference(difficulties));
  const referenceDifficulty = useMemo(
    () => difficulties.find((difficulty) => getDifficultyKey(difficulty) === compareKey) ?? null,
    [compareKey, difficulties]
  );

  const comparisons = useMemo(() => {
    const result = new Map<string, HitsoundRowComparison>();
    if (!enabled || !referenceDifficulty) {
      return result;
    }

    const reference = getDifficultyHitsounds(referenceDifficulty);
    for (const difficulty of difficulties) {
      if (difficulty === referenceDifficulty) {
        continue;
      }
      result.set(
        getDifficultyKey(difficulty),
        compareDifficultyHitsounds(
          getDifficultyHitsounds(difficulty),
          reference,
          difficulty.hitsoundGapPeriods ?? []
        )
      );
    }
    return result;
  }, [difficulties, enabled, referenceDifficulty]);

  const getRowKind = useCallback(
    (key: string): HitsoundRowKind =>
      key === focusKey ? 'lanes' : expanded[key] ? 'compact' : 'line',
    [expanded, focusKey]
  );

  const toggleExpanded = useCallback((key: string) => {
    setExpanded((current) => ({ ...current, [key]: !current[key] }));
  }, []);

  const setCompareKey = useCallback(
    (key: string | null) => {
      // The focus follows the comparison while they are the same difficulty.
      if (focusKey === compareKey && key !== null) {
        setFocusChoice(key);
      }
      setCompareChoice(key);
    },
    [compareKey, focusKey]
  );

  const setFocusKey = useCallback((key: string) => {
    setFocusChoice(key);
    setExpanded((current) => ({ ...current, [key]: false }));
  }, []);

  const getComparison = useCallback((key: string) => comparisons.get(key) ?? null, [comparisons]);

  const isRowShown = useCallback(
    (key: string) => {
      if (!onlyDifferences || key === compareKey || key === focusKey) {
        return true;
      }
      const comparison = comparisons.get(key);
      return !comparison || comparison.differenceTimes.length + comparison.extraTimes.length > 0;
    },
    [compareKey, comparisons, focusKey, onlyDifferences]
  );

  return useMemo(
    () =>
      enabled
        ? {
            compareKey,
            setCompareKey,
            referenceDifficulty,
            focusKey,
            setFocusKey,
            onlyDifferences,
            setOnlyDifferences,
            getRowKind,
            toggleExpanded,
            getComparison,
            isRowShown,
            selectedMomentMs,
            setSelectedMomentMs,
          }
        : null,
    [
      compareKey,
      enabled,
      focusKey,
      getComparison,
      getRowKind,
      isRowShown,
      onlyDifferences,
      referenceDifficulty,
      selectedMomentMs,
      setCompareKey,
      setFocusKey,
      toggleExpanded,
    ]
  );
}
