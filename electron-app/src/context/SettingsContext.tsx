import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import {
  TIMELINE_SCROLL_TICK_STEP_OPTIONS,
  type TimelineScrollTickStep,
} from '../components/overview/objects/constants.ts';
import { parseTimelineThemeVariant } from '../components/overview/objects/timelineTheme/selection.ts';
import { BACKEND_BASE_URL } from '../Constants.ts';
import { DEFAULT_UI_FONT_FAMILY, parseUiFontFamily, type UiFontFamily } from '../theme/fonts';
import { DEFAULT_UI_ZOOM_PERCENT, parseUiZoomPercent } from '../theme/zoom';
import { detectClockFormat, parseClockFormat, type ClockFormat } from '../utils/dateTime';
import { isSemverPreRelease } from '../utils/isSemverPreRelease';
import type { TimelineThemeVariant } from '../components/overview/objects/timelineTheme/types.ts';
import type { TimestampOpenTarget } from '../electron-env';

/** What the Star Rating overview chart shows by default: the cumulative line, the strain overlay, or both. */
export type DifficultyStrainDisplayMode = 'both' | 'starRatingOnly' | 'strainOnly';

/** Which beatmap library/libraries the sidebar reads from. */
export type BeatmapViewMode = 'stable' | 'lazer' | 'both';

/** Chosen "Interpreted as" levels, by mapset folder path and then difficulty name. */
export type SavedDifficultyOverrides = Record<string, Record<string, string>>;

export type { TimestampOpenTarget };

const TIMESTAMP_OPEN_TARGETS = new Set<TimestampOpenTarget>([
  'current',
  'stable',
  'lazer',
  'custom',
]);

export function parseTimestampOpenTarget(value: unknown): TimestampOpenTarget {
  return TIMESTAMP_OPEN_TARGETS.has(value as TimestampOpenTarget)
    ? (value as TimestampOpenTarget)
    : 'current';
}

// Type-safe Settings type
export type Settings = {
  songFolder?: string;
  /** osu!(lazer) data folder (contains client.realm). Auto-detected when unset. */
  lazerDataDir?: string;
  showMinor: boolean;
  /** When showMinor is on, Minor results for these check ids are hidden. When showMinor is off, ignored. */
  hiddenMinorCheckIds: number[];
  /** Opens the issue details drawer and enables issue-row hover when clicking a check. */
  displayIssueDetails: boolean;
  showGamemodeDifficultyNames: boolean;
  showAdvancedAudioAnalysis: boolean;
  /** What the Star Rating overview chart shows by default. */
  difficultyStrainDisplayMode: DifficultyStrainDisplayMode;
  /** Which beatmap library/libraries the sidebar reads from. */
  beatmapViewMode: BeatmapViewMode;
  /** Which client timestamp clicks launch. Currently open client falls back to the osu:// handler. */
  timestampOpenTarget: TimestampOpenTarget;
  timestampOpenStablePath?: string;
  timestampOpenLazerPath?: string;
  timestampOpenCustomCommand?: string;
  /** Last selected stable/lazer tab on the beatmaps list. Only used when beatmapViewMode is 'both'. */
  beatmapLookupMode: 'stable' | 'lazer';
  receivePrereleases: boolean;
  uiFontFamily: UiFontFamily;
  /** Zoom the app starts at and that Ctrl+0 resets to, in percent. */
  uiZoomPercent: number;
  /** 12- or 24-hour clock for every wall-clock time in the app. Defaults to the system locale. */
  clockFormat: ClockFormat;
  /** Objects overview timeline circle style (synced across game modes). */
  timelineThemeVariant: TimelineThemeVariant;
  /** Volume of the song played along the Objects timeline, in percent. */
  timelineAudioVolume: number;
  timelineAudioPlayback: boolean;
  /** Whether the Hitsounds window plays the song without its hitsounds. */
  timelineHitsoundsMuted: boolean;
  /** How many timing ticks Shift + scroll moves along the Objects timeline. */
  timelineScrollTickStep: TimelineScrollTickStep;
  /** When enabled, switching mapsets navigates to the checks tab. */
  goToChecksOnMapsetSwitch: boolean;
  /** Show "what changed since last check run" on the checks tab. */
  showCheckRunDelta: boolean;
  /** Include the unchanged-issues tab in the check run delta panel. */
  checkRunDeltaShowUnchanged: boolean;
  /** Automatically create a snapshot before running checks. */
  autoCreateSnapshotOnCheckRun: boolean;
  /** Remember the chosen "Interpreted as" levels of each mapset across mapset switches and restarts. */
  persistDifficultyOverrides: boolean;
  /** The remembered levels. Only read and written while persistDifficultyOverrides is on. */
  savedDifficultyOverrides: SavedDifficultyOverrides;
  /** Load external check DLLs from CustomChecks. */
  customChecksEnabled: boolean;
  /** Enables bookmarking/pinning beatmapsets for quick lookup in the sidebar. */
  bookmarksEnabled: boolean;
  /** Folder names of bookmarked beatmapsets. */
  bookmarkedFolders: string[];
  // DEV-only: whether to gate Backend in development mode
  gateInDev: boolean;
  /** Whether the user has completed the first-launch setup wizard. */
  hasCompletedSetup: boolean;
  /** Developer option: show per-check timing stats alongside check results. */
  showCheckSpeedStats: boolean;
};

// Context type includes settings and setter
interface SettingsContextType {
  settings: Settings;
  loaded: boolean;
  setSettings: React.Dispatch<React.SetStateAction<Settings>>;
}

const defaultSettings: Settings = {
  songFolder: undefined,
  lazerDataDir: undefined,
  showMinor: false,
  hiddenMinorCheckIds: [],
  displayIssueDetails: true,
  showGamemodeDifficultyNames: true,
  showAdvancedAudioAnalysis: false,
  difficultyStrainDisplayMode: 'strainOnly',
  beatmapViewMode: 'stable',
  beatmapLookupMode: 'stable',
  timestampOpenTarget: 'current',
  timestampOpenStablePath: undefined,
  timestampOpenLazerPath: undefined,
  timestampOpenCustomCommand: undefined,
  receivePrereleases: false,
  uiFontFamily: DEFAULT_UI_FONT_FAMILY,
  uiZoomPercent: DEFAULT_UI_ZOOM_PERCENT,
  clockFormat: detectClockFormat(),
  timelineThemeVariant: 'default',
  timelineAudioVolume: 25,
  timelineAudioPlayback: true,
  timelineHitsoundsMuted: false,
  timelineScrollTickStep: 8,
  goToChecksOnMapsetSwitch: true,
  showCheckRunDelta: true,
  checkRunDeltaShowUnchanged: false,
  autoCreateSnapshotOnCheckRun: true,
  persistDifficultyOverrides: true,
  savedDifficultyOverrides: {},
  customChecksEnabled: false,
  bookmarksEnabled: false,
  bookmarkedFolders: [],
  gateInDev: false,
  hasCompletedSetup: false,
  showCheckSpeedStats: false,
};

async function resolveDefaultReceivePrereleases() {
  const api = window.electronAPI;
  if (!api) return defaultSettings.receivePrereleases;

  try {
    const version = await api.getVersion();
    return isSemverPreRelease(version);
  } catch {
    return defaultSettings.receivePrereleases;
  }
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

export const SettingsProvider = ({ children }: { children: ReactNode }) => {
  const [loaded, setLoaded] = useState(false);
  const [settings, setSettings] = useState<Settings>(defaultSettings);

  async function loadSettings(): Promise<{
    savedSongFolder?: string;
    savedLazerDataDir?: string;
  }> {
    const api = window.electronAPI;
    const inferredReceivePrereleases = await resolveDefaultReceivePrereleases();

    if (!api) {
      setSettings({
        ...defaultSettings,
        receivePrereleases: inferredReceivePrereleases,
      });
      setLoaded(true);
      return {};
    }

    try {
      const text = await api.settings.read();
      if (!text) {
        setSettings({
          ...defaultSettings,
          receivePrereleases: inferredReceivePrereleases,
        });
        return {};
      }

      const loaded = JSON.parse(text);

      if (loaded?.receivePrereleases === undefined) {
        loaded.receivePrereleases = inferredReceivePrereleases;
      }

      let beatmapViewMode: BeatmapViewMode = defaultSettings.beatmapViewMode;
      if (
        loaded?.beatmapViewMode === 'stable' ||
        loaded?.beatmapViewMode === 'lazer' ||
        loaded?.beatmapViewMode === 'both'
      ) {
        beatmapViewMode = loaded.beatmapViewMode;
      } else if (typeof loaded?.lazerLookupEnabled === 'boolean') {
        // Migrated from the old experimental toggle: enabled meant both libraries were browsable.
        beatmapViewMode = loaded.lazerLookupEnabled ? 'both' : 'stable';
      }

      setSettings({
        ...defaultSettings,
        ...loaded,
        hiddenMinorCheckIds: Array.isArray(loaded?.hiddenMinorCheckIds)
          ? loaded.hiddenMinorCheckIds
          : defaultSettings.hiddenMinorCheckIds,
        bookmarkedFolders: Array.isArray(loaded?.bookmarkedFolders)
          ? loaded.bookmarkedFolders
          : defaultSettings.bookmarkedFolders,
        savedDifficultyOverrides:
          loaded?.savedDifficultyOverrides &&
          typeof loaded.savedDifficultyOverrides === 'object' &&
          !Array.isArray(loaded.savedDifficultyOverrides)
            ? loaded.savedDifficultyOverrides
            : defaultSettings.savedDifficultyOverrides,
        beatmapViewMode,
        timelineHitsoundsMuted: loaded?.timelineHitsoundsMuted === true,
        beatmapLookupMode: loaded?.beatmapLookupMode === 'lazer' ? 'lazer' : 'stable',
        timestampOpenTarget: parseTimestampOpenTarget(loaded?.timestampOpenTarget),
        timestampOpenStablePath:
          typeof loaded?.timestampOpenStablePath === 'string'
            ? loaded.timestampOpenStablePath
            : undefined,
        timestampOpenLazerPath:
          typeof loaded?.timestampOpenLazerPath === 'string'
            ? loaded.timestampOpenLazerPath
            : undefined,
        timestampOpenCustomCommand:
          typeof loaded?.timestampOpenCustomCommand === 'string'
            ? loaded.timestampOpenCustomCommand
            : undefined,
        uiFontFamily: parseUiFontFamily(loaded?.uiFontFamily),
        uiZoomPercent: parseUiZoomPercent(loaded?.uiZoomPercent),
        clockFormat: parseClockFormat(loaded?.clockFormat),
        timelineThemeVariant: parseTimelineThemeVariant(loaded?.timelineThemeVariant ?? null),
        timelineScrollTickStep: TIMELINE_SCROLL_TICK_STEP_OPTIONS.includes(
          loaded?.timelineScrollTickStep
        )
          ? loaded.timelineScrollTickStep
          : defaultSettings.timelineScrollTickStep,
      });

      const savedSongFolder =
        typeof loaded?.songFolder === 'string' ? loaded.songFolder.trim() : undefined;
      const savedLazerDataDir =
        typeof loaded?.lazerDataDir === 'string' ? loaded.lazerDataDir.trim() : undefined;
      return {
        savedSongFolder: savedSongFolder || undefined,
        savedLazerDataDir: savedLazerDataDir || undefined,
      };
    } catch (e) {
      console.error('[Settings] Error loading settings. Using defaults.', e);
      setSettings({
        ...defaultSettings,
        receivePrereleases: inferredReceivePrereleases,
      });
      return {};
    } finally {
      setLoaded(true);
    }
  }

  async function saveSettings(newSettings: Settings) {
    const api = window.electronAPI;
    if (!api) return;
    try {
      await api.settings.write(JSON.stringify(newSettings, null, 2));
    } catch (e) {
      console.error('[Settings] Error saving settings:', e);
    }
  }

  async function findOsuLocationAndSet(savedSongFolder?: string) {
    if (savedSongFolder) {
      return;
    }

    try {
      const res = await fetch(`${BACKEND_BASE_URL}/beatmap/songsFolder`);

      if (res.ok) {
        const data = await res.json();
        const songFolder = data.songsFolder;
        setSettings((prev) => ({ ...prev, songFolder: songFolder }));
        return;
      }
    } catch (e) {
      console.error('[Settings] Error finding osu! location:', e);
    }
  }

  async function findLazerDataDirAndSet(savedLazerDataDir?: string) {
    if (savedLazerDataDir) {
      return;
    }

    try {
      const res = await fetch(`${BACKEND_BASE_URL}/beatmap/lazer/dataDir`);

      if (res.ok) {
        const data = await res.json();
        const lazerDataDir = data.lazerDataDir;
        setSettings((prev) => ({ ...prev, lazerDataDir }));
      }
    } catch (e) {
      console.error('[Settings] Error finding lazer data folder:', e);
    }
  }

  useEffect(() => {
    let cancelled = false;

    void Promise.resolve().then(() => {
      if (cancelled) return;
      loadSettings().then(({ savedSongFolder, savedLazerDataDir }) => {
        if (cancelled) return;
        findOsuLocationAndSet(savedSongFolder);
        findLazerDataDirAndSet(savedLazerDataDir);
      });
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (settings != defaultSettings) {
      saveSettings(settings);
    }
  }, [settings]);

  // The window already starts at the saved zoom; this applies changes made in settings.
  useEffect(() => {
    if (!loaded) return;
    void window.electronAPI?.window.setDefaultZoom(settings.uiZoomPercent);
  }, [loaded, settings.uiZoomPercent]);

  return (
    <SettingsContext.Provider value={{ settings, loaded, setSettings }}>
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettings = () => {
  const context = useContext(SettingsContext);
  if (!context) throw new Error('useSettings must be used within SettingsProvider');
  return context;
};
