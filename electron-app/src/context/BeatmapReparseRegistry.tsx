import { useHotkeys, type HotkeyItem } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { IconAlertCircle, IconCheck } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { useBeatmap } from './BeatmapContext.tsx';
import { useSettings } from './SettingsContext.tsx';
import BeatmapApi from '../client/BeatmapApi.ts';

/** Runs before all beatmap-scoped queries are invalidated (e.g. clear checks override state). */
export type BeatmapRefreshSideEffect = () => void | Promise<void>;

interface BeatmapReparseContextValue {
  registerReparse: (handler: BeatmapRefreshSideEffect) => () => void;
  triggerReparse: () => Promise<void>;
}

const BeatmapReparseContext = createContext<BeatmapReparseContextValue | null>(null);

const REPARSE_TOAST_ID = 'beatmap-reparse-result';

function queryKeyMatchesBeatmapFolderPath(queryKey: unknown, beatmapFolderPath: string): boolean {
  return Array.isArray(queryKey) && queryKey.length >= 2 && queryKey[1] === beatmapFolderPath;
}

export function BeatmapReparseProvider({ children }: { children: ReactNode }) {
  const {
    beatmapFolderPath,
    lazerSourceSetId,
    lazerSourceOnlineSetId,
    setSelectedLazerFolderPath,
  } = useBeatmap();
  const { settings } = useSettings();
  const queryClient = useQueryClient();
  const sideEffectHandlersRef = useRef(new Set<BeatmapRefreshSideEffect>());

  const registerReparse = useCallback((handler: BeatmapRefreshSideEffect) => {
    sideEffectHandlersRef.current.add(handler);
    return () => {
      sideEffectHandlersRef.current.delete(handler);
    };
  }, []);

  const triggerReparse = useCallback(async () => {
    if (!beatmapFolderPath) {
      return;
    }

    notifications.show({
      id: REPARSE_TOAST_ID,
      loading: true,
      message: 'Refreshing mapset…',
      color: 'primary',
      autoClose: false,
      withCloseButton: false,
      loaderProps: { size: 18, color: 'white' },
    });

    try {
      let checksFolderPath = beatmapFolderPath;

      if (lazerSourceSetId) {
        const result = await BeatmapApi.materializeLazer(lazerSourceSetId, settings.lazerDataDir);
        if (!result.success || !result.folderPath) {
          throw new Error(result.errorMessage ?? "Couldn't re-sync this mapset from lazer.");
        }

        const resolvedSetId = result.beatmapSetId || lazerSourceSetId;
        checksFolderPath = result.folderPath;
        setSelectedLazerFolderPath(resolvedSetId, result.folderPath, lazerSourceOnlineSetId);

        await queryClient.invalidateQueries({
          queryKey: ['lazer-beatmaps'],
          refetchType: 'all',
        });
      }

      const sideEffects = [...sideEffectHandlersRef.current];
      await Promise.all(sideEffects.map((fn) => Promise.resolve(fn())));

      const pathsToInvalidate = new Set([beatmapFolderPath, checksFolderPath]);
      await queryClient.invalidateQueries({
        predicate: (query) =>
          [...pathsToInvalidate].some((path) =>
            queryKeyMatchesBeatmapFolderPath(query.queryKey, path)
          ),
        refetchType: 'all',
      });

      notifications.update({
        id: REPARSE_TOAST_ID,
        loading: false,
        color: 'green',
        message: 'Mapset refreshed.',
        icon: <IconCheck size={16} />,
        autoClose: 1500,
        withCloseButton: false,
      });
    } catch (error) {
      console.error('Beatmap reparse failed:', error);
      notifications.update({
        id: REPARSE_TOAST_ID,
        loading: false,
        color: 'red',
        message: error instanceof Error ? error.message : "Couldn't refresh the mapset.",
        autoClose: 5000,
        icon: <IconAlertCircle size={16} />,
        withCloseButton: true,
      });
    }
  }, [
    beatmapFolderPath,
    lazerSourceSetId,
    lazerSourceOnlineSetId,
    setSelectedLazerFolderPath,
    settings.lazerDataDir,
    queryClient,
  ]);

  const f5Hotkeys = useMemo<HotkeyItem[]>(
    () => [['F5', () => void triggerReparse(), { preventDefault: true }]],
    [triggerReparse]
  );
  useHotkeys(f5Hotkeys, [], true);

  const value = useMemo(
    () => ({ registerReparse, triggerReparse }),
    [registerReparse, triggerReparse]
  );

  return <BeatmapReparseContext.Provider value={value}>{children}</BeatmapReparseContext.Provider>;
}

export function useBeatmapReparse() {
  const ctx = useContext(BeatmapReparseContext);
  if (!ctx) {
    throw new Error('useBeatmapReparse must be used within BeatmapReparseProvider');
  }
  return ctx;
}

export function useRegisterBeatmapReparse(handler: BeatmapRefreshSideEffect) {
  const { registerReparse } = useBeatmapReparse();
  useEffect(() => registerReparse(handler), [handler, registerReparse]);
}
