import { findSnapSectionAt, getHitsoundSnapSections } from './hitsoundSnap.ts';
import { buildBeatmapResourceUrl } from '../../../utils/buildBeatmapFolderPath.ts';
import type { WebAudioSong } from './webAudioSong.ts';
import type { ObjectsOverviewDifficulty } from '../../../Types';

/**
 * The default skin's sounds, for everything a mapset leaves to the skin. Inlined so they load the
 * same in the built app (served from file://, where fetch can't read files), and only when the
 * Hitsounds window first plays.
 */
const DEFAULT_SAMPLES = import.meta.glob<string>('../../../assets/hitsounds/*.wav', {
  query: '?inline',
  import: 'default',
});

/** How far ahead hits are handed to the audio clock, so a slow frame can't delay them. */
const LOOKAHEAD_S = 0.15;
/** A hit this late (after a hitch) is skipped rather than played out of time. */
const LATE_LIMIT_MS = 30;
const SAMPLESETS = new Set(['normal', 'soft', 'drum']);

/** One sound the game plays: a hit's hitnormal or addition, or a slider tick. */
export type HitsoundCue = {
  timeMs: number;
  /** The sound's name without index or extension, as the skin names it: "soft-hitwhistle". */
  name: string;
  customIndex: number;
  /** 0 to 100, from the timing section the sound is in. */
  volume: number;
};

const cuesByDifficulty = new WeakMap<ObjectsOverviewDifficulty, HitsoundCue[]>();

/** Every sound a difficulty plays, in order. Slider slides and whistles (held sounds) are left out. */
export function getHitsoundCues(difficulty: ObjectsOverviewDifficulty): HitsoundCue[] {
  const cached = cuesByDifficulty.get(difficulty);
  if (cached) {
    return cached;
  }

  const sections = getHitsoundSnapSections(difficulty);
  const seen = new Set<string>();
  const cues: HitsoundCue[] = [];
  for (const sample of difficulty.timelineSamples ?? []) {
    const kind =
      sample.source === 'Edge' && sample.hitSound
        ? `hit${sample.hitSound.toLowerCase()}`
        : sample.source === 'Tick'
          ? 'slidertick'
          : null;
    const sampleset = (sample.sampleset || 'Normal').toLowerCase();
    if (!kind || !SAMPLESETS.has(sampleset)) {
      continue;
    }

    const name = `${sampleset}-${kind}`;
    const key = `${Math.round(sample.timeMs)}|${name}|${sample.customIndex}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    const volume = findSnapSectionAt(sections, sample.timeMs)?.volume;
    cues.push({
      timeMs: sample.timeMs,
      name,
      customIndex: sample.customIndex,
      volume: volume ?? 100,
    });
  }

  cues.sort((left, right) => left.timeMs - right.timeMs);
  cuesByDifficulty.set(difficulty, cues);
  return cues;
}

type SampleSource = { key: string; load: () => Promise<ArrayBuffer> };

/**
 * Plays a difficulty's hitsounds along with the song, the way the game picks them: index 0 always
 * plays the skin's sound; another index plays the mapset's file for it ("soft-hitwhistle2", or
 * "soft-hitwhistle" for index 1) when the mapset has one, else the skin's. A mapset file that
 * holds no sound (the usual way to silence a hit) plays nothing.
 *
 * Driven by the timeline player: `onFrame` while the song plays steadily, `onInterrupt` when it
 * stops, seeks or waits.
 */
export class HitsoundSamplePlayer {
  private readonly song: WebAudioSong;
  private readonly context: AudioContext;
  private cues: HitsoundCue[] = [];
  /** The next cue to hand over, or -1 to find it again from where the song is. */
  private nextIndex = -1;
  private folder: string | null = null;
  /** The mapset's own sound files, by name without extension, lower case. */
  private mapsetFiles = new Map<string, string>();
  private readonly loading = new Map<string, Promise<AudioBuffer | null>>();
  private readonly buffers = new Map<string, AudioBuffer | null>();
  /** Every sound lined up or still ringing, with the hit it plays and when it starts. */
  private readonly playingSources = new Set<AudioBufferSourceNode>();
  private volume = 1;
  private enabled = true;

  /** Plays through the song's audio clock, which is what keeps the two together. */
  constructor(song: WebAudioSong) {
    this.song = song;
    this.context = song.context;
  }

  setSource(cues: HitsoundCue[], folder: string | null, mapsetFileNames: string[]) {
    this.cues = cues;
    this.folder = folder;
    this.mapsetFiles = new Map(
      mapsetFileNames.map((fileName) => [
        fileName.replace(/\.[^./\\]+$/, '').toLowerCase(),
        fileName,
      ])
    );
    this.onInterrupt();
    // Loads the sounds as soon as the window opens.
    this.preload();
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) {
      this.onInterrupt();
    }
  }

  onVolume(percent: number) {
    if (Number.isFinite(percent)) {
      this.volume = Math.max(0, Math.min(1, percent / 100));
    }
  }

  onFrame() {
    const { context } = this;
    if (!this.enabled || this.cues.length === 0) {
      return;
    }

    if (context.state === 'suspended') {
      void context.resume();
    }

    const nowS = context.currentTime;
    if (this.nextIndex < 0) {
      const songMs = this.song.songMsAt(nowS);
      if (songMs === null) {
        return;
      }
      this.nextIndex = this.findFirstCueFrom(songMs);
    }

    // Each hit starts on the audio clock exactly when its moment of the song does.
    while (this.nextIndex < this.cues.length) {
      const cue = this.cues[this.nextIndex];
      const startAt = this.song.contextTimeAt(cue.timeMs);
      if (startAt === null || startAt > nowS + LOOKAHEAD_S) {
        break;
      }
      this.nextIndex += 1;
      if ((nowS - startAt) * 1000 <= LATE_LIMIT_MS) {
        this.schedule(cue, Math.max(nowS, startAt));
      }
    }
  }

  private stopSource(source: AudioBufferSourceNode) {
    this.playingSources.delete(source);
    try {
      source.stop();
    } catch {
      // Already stopped.
    }
  }

  onInterrupt() {
    this.nextIndex = -1;
    for (const source of [...this.playingSources]) {
      this.stopSource(source);
    }
  }

  /** The audio clock belongs to the song, which closes it. */
  dispose() {
    this.onInterrupt();
  }

  /** Decodes every sound the difficulty uses up front, so the first hits aren't late. */
  private preload() {
    const seen = new Set<string>();
    for (const cue of this.cues) {
      const source = this.resolve(cue);
      if (!seen.has(source.key)) {
        seen.add(source.key);
        void this.loadBuffer(source);
      }
    }
  }

  private schedule(cue: HitsoundCue, atSeconds: number) {
    const { context } = this;
    const buffer = this.buffers.get(this.resolve(cue).key);
    // Still loading (only right at the start) or silent: nothing to play.
    if (!buffer || this.volume === 0 || cue.volume <= 0) {
      return;
    }

    const gain = context.createGain();
    gain.gain.value = this.volume * (cue.volume / 100);
    gain.connect(context.destination);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);
    source.onended = () => {
      this.playingSources.delete(source);
      gain.disconnect();
    };
    this.playingSources.add(source);
    source.start(atSeconds);
  }

  private resolve(cue: HitsoundCue): SampleSource {
    if (cue.customIndex !== 0 && this.folder) {
      const fileName = this.mapsetFiles.get(
        cue.customIndex === 1 ? cue.name : `${cue.name}${cue.customIndex}`
      );
      if (fileName) {
        const url = buildBeatmapResourceUrl(this.folder, fileName);
        return {
          key: `mapset:${url}`,
          load: () => fetch(url).then((response) => readBytes(response)),
        };
      }
    }

    const loader = DEFAULT_SAMPLES[`../../../assets/hitsounds/${cue.name}.wav`];
    return {
      key: `default:${cue.name}`,
      load: async () => {
        if (!loader) {
          throw new Error(`No default sound for ${cue.name}`);
        }
        return readBytes(await fetch(await loader()));
      },
    };
  }

  private loadBuffer(source: SampleSource) {
    let promise = this.loading.get(source.key);
    if (!promise) {
      const { context } = this;
      promise = source
        .load()
        .then((bytes) => (bytes.byteLength > 0 ? context.decodeAudioData(bytes) : null))
        // A file the browser can't decode (often an empty one that silences a hit) stays silent.
        .catch(() => null)
        .then((buffer) => {
          this.buffers.set(source.key, buffer);
          return buffer;
        });
      this.loading.set(source.key, promise);
    }
    return promise;
  }

  private findFirstCueFrom(songMs: number) {
    let low = 0;
    let high = this.cues.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.cues[middle].timeMs < songMs) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low;
  }
}

function readBytes(response: Response) {
  if (!response.ok) {
    throw new Error(`Could not load the sound (${response.status}).`);
  }
  return response.arrayBuffer();
}
