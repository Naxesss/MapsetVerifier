/** What the timeline player needs from a song: the parts of an audio element it uses. */
export type SongAudio = Pick<
  HTMLAudioElement,
  | 'currentTime'
  | 'paused'
  | 'ended'
  | 'volume'
  | 'preload'
  | 'src'
  | 'play'
  | 'pause'
  | 'load'
  | 'removeAttribute'
  | 'addEventListener'
  | 'removeEventListener'
>;

/** How far ahead a start is handed to the audio clock, so the first samples aren't cut. */
const START_LEAD_S = 0.01;

/**
 * Plays the song from the decoded file through Web Audio, standing in for an audio element.
 *
 * An audio element's jumps don't land exactly where it says (tens of milliseconds off, differently
 * each time) and it runs on its own clock, so sounds lined up against it drift. Here the song and
 * the hitsounds share one audio clock, a jump lands on the exact sample, and `contextTimeAt` says
 * exactly when any moment of the song plays: the same way the game keeps them together.
 */
export class WebAudioSong extends EventTarget implements SongAudio {
  readonly context = new AudioContext();
  preload: '' | 'none' | 'metadata' | 'auto' = 'auto';

  private readonly gain: GainNode;
  private buffer: AudioBuffer | null = null;
  private url = '';
  private loadId = 0;
  private source: AudioBufferSourceNode | null = null;
  /** While playing: the audio clock time the song's `offsetS` plays at. */
  private startContextS = 0;
  private offsetS = 0;
  private isPaused = true;
  private hasEnded = false;
  /** Play was pressed before the song finished loading. */
  private playWhenLoaded = false;

  constructor() {
    super();
    this.gain = this.context.createGain();
    this.gain.connect(this.context.destination);
  }

  get src() {
    return this.url;
  }

  set src(url: string) {
    this.unloadBuffer();
    this.url = url;
    const id = ++this.loadId;
    // Skips the cache: the copy an audio element stored can't be read by this page.
    fetch(url, { cache: 'no-store' })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Could not load the song (${response.status}).`);
        }
        return response.arrayBuffer();
      })
      .then((bytes) => this.context.decodeAudioData(bytes))
      .then((buffer) => {
        if (id !== this.loadId) {
          return;
        }
        this.buffer = buffer;
        if (this.playWhenLoaded) {
          this.playWhenLoaded = false;
          this.startSource(this.offsetS);
          this.emit('playing');
        }
      })
      .catch((error: unknown) => {
        if (id === this.loadId) {
          console.error('[Timeline] Could not load the song:', error);
          this.emit('error');
        }
      });
  }

  get paused() {
    return this.isPaused;
  }

  get ended() {
    return this.hasEnded;
  }

  get volume() {
    return this.gain.gain.value;
  }

  set volume(value: number) {
    this.gain.gain.value = value;
  }

  /** The part of the song being heard now, so after the speakers' delay. */
  get currentTime() {
    if (!this.source) {
      return this.offsetS;
    }
    const heardS = this.getHeardContextTime();
    return Math.min(this.getDurationS(), this.offsetS + Math.max(0, heardS - this.startContextS));
  }

  /**
   * The audio clock time reaching the speakers right now. The audio clock itself only moves in
   * steps of about 10 ms, which would make the timeline judder, so this goes from the output's
   * last timestamp and the page's own smooth clock.
   */
  private getHeardContextTime() {
    const stamp = this.context.getOutputTimestamp?.();
    if (stamp?.contextTime !== undefined && stamp.performanceTime) {
      return stamp.contextTime + (performance.now() - stamp.performanceTime) / 1000;
    }
    return this.context.currentTime - this.getOutputDelayS();
  }

  set currentTime(seconds: number) {
    const position = Math.max(0, Math.min(this.getDurationS(), seconds));
    this.hasEnded = false;
    this.emit('seeking');
    if (this.source) {
      this.startSource(position);
    } else {
      this.offsetS = position;
    }
    this.emit('seeked');
  }

  /** The audio clock time a moment of the song plays at, or null while it isn't playing. */
  contextTimeAt(songMs: number) {
    return this.source ? this.startContextS + (songMs / 1000 - this.offsetS) : null;
  }

  /** The moment of the song (ms) playing at an audio clock time, or null while it isn't playing. */
  songMsAt(contextTimeS: number) {
    return this.source ? (this.offsetS + (contextTimeS - this.startContextS)) * 1000 : null;
  }

  play() {
    void this.context.resume();
    if (!this.isPaused) {
      return Promise.resolve();
    }

    this.isPaused = false;
    if (this.hasEnded) {
      this.hasEnded = false;
      this.offsetS = 0;
    }

    if (this.buffer) {
      this.startSource(this.offsetS);
      this.emit('playing');
    } else {
      this.playWhenLoaded = true;
      this.emit('waiting');
    }
    return Promise.resolve();
  }

  pause() {
    if (this.isPaused) {
      return;
    }

    this.offsetS = this.currentTime;
    this.stopSource();
    this.playWhenLoaded = false;
    this.isPaused = true;
    this.emit('pause');
  }

  load() {
    // Only called to let go of the song once `src` is removed.
  }

  removeAttribute(name: string) {
    if (name === 'src') {
      this.unloadBuffer();
      this.url = '';
    }
  }

  dispose() {
    this.unloadBuffer();
    if (this.context.state !== 'closed') {
      void this.context.close();
    }
  }

  private unloadBuffer() {
    this.loadId += 1;
    this.stopSource();
    this.buffer = null;
    this.isPaused = true;
    this.playWhenLoaded = false;
    this.offsetS = 0;
    this.hasEnded = false;
  }

  private startSource(positionS: number) {
    this.stopSource();
    if (!this.buffer) {
      this.offsetS = positionS;
      return;
    }

    const source = this.context.createBufferSource();
    source.buffer = this.buffer;
    source.connect(this.gain);
    source.onended = () => {
      if (this.source !== source) {
        return;
      }
      this.source = null;
      this.offsetS = this.getDurationS();
      this.isPaused = true;
      this.hasEnded = true;
      this.emit('ended');
    };

    this.startContextS = this.context.currentTime + START_LEAD_S;
    this.offsetS = positionS;
    this.source = source;
    source.start(this.startContextS, positionS);
  }

  private stopSource() {
    const { source } = this;
    if (!source) {
      return;
    }
    this.source = null;
    source.onended = null;
    try {
      source.stop();
    } catch {
      // Not started or already stopped.
    }
    source.disconnect();
  }

  private getDurationS() {
    return this.buffer?.duration ?? Number.POSITIVE_INFINITY;
  }

  private getOutputDelayS() {
    return this.context.baseLatency + (this.context.outputLatency || 0);
  }

  /** Later, like an audio element's events, so a handler never runs inside the call that fired it. */
  private emit(type: string) {
    queueMicrotask(() => this.dispatchEvent(new Event(type)));
  }
}
