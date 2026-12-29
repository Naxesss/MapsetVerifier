import { useMutation } from '@tanstack/react-query';
import React from 'react';
import { FetchError } from '../../../client/ApiHelper';
import BeatmapApi from '../../../client/BeatmapApi';
import { useSettings, type SavedDifficultyOverrides } from '../../../context/SettingsContext';
import { ApiCategoryCheckResult, ApiCategoryOverrideCheckResult } from '../../../Types';

interface UseDifficultyOverrideArgs {
  beatmapFolderPath?: string;
  /** The mapset's difficulties, once its checks have run. */
  difficulties?: ApiCategoryCheckResult[];
  /** When the mapset's checks last finished; remembered levels are re-run whenever it changes. */
  checksUpdatedAt: number;
}

interface OverrideState {
  [difficultyName: string]: {
    overrideLevel: string;
    result: ApiCategoryOverrideCheckResult;
  };
}

/** Most mapsets to remember levels for, so the settings file can't grow without bound. */
const MAX_SAVED_MAPSETS = 1000;

/**
 * Sets the remembered level of a difficulty, or forgets it when `level` is null. The changed mapset
 * moves to the end, so the mapsets dropped past the limit are the least recently changed ones.
 */
function withSavedLevel(
  saved: SavedDifficultyOverrides,
  folderPath: string,
  difficultyName: string,
  level: string | null
): SavedDifficultyOverrides {
  const levels = { ...saved[folderPath] };
  if (level === null) {
    delete levels[difficultyName];
  } else {
    levels[difficultyName] = level;
  }

  const entries = Object.entries(saved).filter(([path]) => path !== folderPath);
  if (Object.keys(levels).length > 0) entries.push([folderPath, levels]);
  return Object.fromEntries(entries.slice(-MAX_SAVED_MAPSETS));
}

export function useDifficultyOverride({
  beatmapFolderPath,
  difficulties,
  checksUpdatedAt,
}: UseDifficultyOverrideArgs) {
  const { settings, setSettings } = useSettings();
  const persist = settings.persistDifficultyOverrides;
  const [overrides, setOverrides] = React.useState<OverrideState>({});
  /** The level each difficulty is being re-run at right now. */
  const [pendingLevels, setPendingLevels] = React.useState<Record<string, string>>({});
  // The latest choice per difficulty wins: each run gets an id, and a run only applies its result
  // while it is still the latest one for its difficulty. Choosing another level, going back to the
  // default or a reset makes older runs stale, so they are ignored when they finish.
  const nextRequestIdRef = React.useRef(0);
  const latestRequestIdsRef = React.useRef<Record<string, number>>({});

  const {
    mutateAsync,
    error,
    reset: resetMutation,
  } = useMutation<
    ApiCategoryOverrideCheckResult,
    FetchError,
    { difficultyName: string; overrideDifficulty: string }
  >({
    mutationFn: async ({ difficultyName, overrideDifficulty }) => {
      if (!beatmapFolderPath) throw new Error('Beatmap folder path unavailable');
      return BeatmapApi.runCheckOverride(beatmapFolderPath, difficultyName, overrideDifficulty);
    },
  });

  // With remembering on, every finished check run (another mapset, a refresh, coming back to the
  // page) starts over from the remembered levels: they show as pending right away, and the effect
  // below re-runs them. With it off, switching mapsets only clears the chosen levels, so they don't
  // carry over to a difficulty with the same name.
  const restoreKey = beatmapFolderPath
    ? `${persist ? checksUpdatedAt : 'off'}:${beatmapFolderPath}`
    : null;
  const [restore, setRestore] = React.useState<{
    key: string | null;
    levels: Record<string, string>;
  }>({ key: null, levels: {} });

  if (restoreKey !== restore.key) {
    const saved =
      persist && beatmapFolderPath
        ? settings.savedDifficultyOverrides[beatmapFolderPath]
        : undefined;
    const levels = Object.fromEntries(
      Object.entries(saved ?? {}).filter(([name]) => difficulties?.some((d) => d.category === name))
    );
    setRestore({ key: restoreKey, levels });
    setOverrides({});
    setPendingLevels(levels);
  }

  const saveLevel = (difficultyName: string, level: string | null) => {
    if (!persist || !beatmapFolderPath) return;
    setSettings((prev) => ({
      ...prev,
      savedDifficultyOverrides: withSavedLevel(
        prev.savedDifficultyOverrides,
        beatmapFolderPath,
        difficultyName,
        level
      ),
    }));
  };

  const invalidateRequest = (difficultyName: string) => {
    const requestId = ++nextRequestIdRef.current;
    latestRequestIdsRef.current[difficultyName] = requestId;
    return requestId;
  };

  const removePending = (difficultyName: string) => {
    setPendingLevels((prev) => {
      if (!(difficultyName in prev)) return prev;
      const next = { ...prev };
      delete next[difficultyName];
      return next;
    });
  };

  /** Runs the checks at a level that is already shown as pending. */
  const runOverride = (difficultyName: string, overrideDifficulty: string) => {
    const requestId = invalidateRequest(difficultyName);
    const isLatest = () => latestRequestIdsRef.current[difficultyName] === requestId;

    mutateAsync({ difficultyName, overrideDifficulty })
      .then((result) => {
        if (!isLatest()) return;
        setOverrides((prev) => ({
          ...prev,
          [difficultyName]: { overrideLevel: overrideDifficulty, result },
        }));
      })
      // The error is kept by the mutation; the switch falls back to the last applied level.
      .catch(() => {})
      .finally(() => {
        if (isLatest()) removePending(difficultyName);
      });
  };

  React.useEffect(() => {
    for (const [difficultyName, level] of Object.entries(restore.levels)) {
      runOverride(difficultyName, level);
    }
    // Runs for the previous mapset or check run must not apply to the next one.
    return () => {
      latestRequestIdsRef.current = {};
    };
  }, [restore]);

  const applyOverride = (difficultyName: string, overrideDifficulty: string) => {
    setPendingLevels((prev) => ({ ...prev, [difficultyName]: overrideDifficulty }));
    saveLevel(difficultyName, overrideDifficulty);
    runOverride(difficultyName, overrideDifficulty);
  };

  const clearOverride = (difficultyName: string) => {
    saveLevel(difficultyName, null);
    invalidateRequest(difficultyName);
    removePending(difficultyName);
    setOverrides((prev) => {
      const next = { ...prev };
      delete next[difficultyName];
      return next;
    });
  };

  const clearAllOverrides = React.useCallback(() => {
    setOverrides({});
  }, []);

  const getOverrideResult = React.useCallback(
    (difficultyName: string): ApiCategoryOverrideCheckResult | undefined => {
      return overrides[difficultyName]?.result;
    },
    [overrides]
  );

  const getOverrideLevel = React.useCallback(
    (difficultyName: string): string | undefined => {
      return overrides[difficultyName]?.overrideLevel;
    },
    [overrides]
  );

  /** The level a difficulty is being re-run at, shown as chosen while its checks load. */
  const getPendingLevel = React.useCallback(
    (difficultyName: string): string | undefined => pendingLevels[difficultyName],
    [pendingLevels]
  );

  const reset = React.useCallback(() => {
    latestRequestIdsRef.current = {};
    setOverrides({});
    setPendingLevels({});
    resetMutation();
  }, [resetMutation]);

  return {
    overrides,
    applyOverride,
    clearOverride,
    clearAllOverrides,
    getOverrideResult,
    getOverrideLevel,
    getPendingLevel,
    error,
    reset,
  };
}
