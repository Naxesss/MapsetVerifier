import { getTimelineX, getTimestampAtPlayhead } from './timelineUtils.ts';
import type { HorizontalScroller } from './horizontalView.tsx';
import type { SongAudio } from './webAudioSong.ts';

const MAX_CLOCK_DRIFT_MS = 60;
const CLOCK_SLEW = 0.08;
const SCRUB_SETTLE_MS = 120;
/**
 * After a start or jump the song is silent for a moment (about 60 ms on Windows) while its time
 * already reads as moving. The clock starts once the song has truly moved this far.
 */
const RESUME_SETTLE_MS = 30;
/** Gives up waiting for that, should the song's time not move as expected. */
const RESUME_TIMEOUT_MS = 250;
/** The browser may snap a written scroll position to a physical pixel, so it reads back different. */
const SCROLL_POSITION_TOLERANCE_PX = 1;

type TimelineGeometry = {
  timelineWidth: number;
  startTimeMs: number;
  endTimeMs: number;
  originX: number;
  endPaddingPx: number;
};

/** Something that plays along with the song, such as the hitsounds. */
export type TimelinePlayerListener = {
  /** Each frame while the song plays steadily. */
  onFrame: () => void;
  /** The song stopped, jumped or is waiting: whatever was lined up must not play. */
  onInterrupt: () => void;
  onVolume: (percent: number) => void;
};

type TimelinePlayerCallbacks = {
  onPlayingChange: (playing: boolean) => void;
  onFailedChange: (failed: boolean) => void;
};

/**
 * Runs outside of React on purpose: a frame only writes the scroll position and the cursor's
 * compositor-only transform, so playing never re-renders a row.
 *
 * Audio seeks are deferred, to the resume when paused and to when the steps stop while playing, as
 * seeking on every scroll would make the song stutter.
 */
export class TimelinePlayer {
  private readonly audio: SongAudio;
  private readonly callbacks: TimelinePlayerCallbacks;

  private scroller: HorizontalScroller | null = null;
  private cursor: HTMLElement | null = null;
  private geometry: TimelineGeometry = {
    timelineWidth: 1,
    startTimeMs: 0,
    endTimeMs: 1,
    originX: 0,
    endPaddingPx: 0,
  };
  private viewportWidth = 0;
  /** The position last written or seen, to tell a user's scroll from one of our own. */
  private knownScrollLeft = Number.NaN;

  private timeMs = 0;
  private seekPending = true;
  private frame: number | null = null;
  private waitingForAudio = false;
  private scrubTimer: number | null = null;
  private clockMediaMs = 0;
  private clockPerfMs = 0;
  /** Set from a start or jump until the song has truly moved: where it was, and since when. */
  private resumeFrom: { mediaMs: number; perfMs: number } | null = null;
  private hasSource = false;
  private failed = false;
  private listener: TimelinePlayerListener | null = null;
  private volumePercent = 100;
  /** The user holds the view (a drag), so moving it while playing pauses the song until let go. */
  private holding = false;
  /** The song is silenced by that hold while still counting as playing. */
  private heldBySeek = false;

  /** Plays the song through `audio` when given, else through an audio element of its own. */
  constructor(callbacks: TimelinePlayerCallbacks, audio?: SongAudio) {
    this.callbacks = callbacks;
    this.audio = audio ?? new Audio();
    this.audio.preload = 'auto';
  }

  get playing() {
    return this.frame !== null;
  }

  get currentTimeMs() {
    return this.timeMs;
  }

  setVolume(percent: number) {
    // Comes from the settings file, and assigning anything but a finite number throws.
    if (Number.isFinite(percent)) {
      this.audio.volume = Math.max(0, Math.min(1, percent / 100));
      this.volumePercent = percent;
      this.listener?.onVolume(percent);
    }
  }

  setListener(listener: TimelinePlayerListener | null) {
    this.listener?.onInterrupt();
    this.listener = listener;
    listener?.onVolume(this.volumePercent);
  }

  attach(scroller: HorizontalScroller, cursor: HTMLElement) {
    this.scroller = scroller;
    this.cursor = cursor;
    this.viewportWidth = scroller.clientWidth;
    scroller.addEventListener('scroll', this.handleScroll, { passive: true });
  }

  detach() {
    this.scroller?.removeEventListener('scroll', this.handleScroll);
    this.scroller = null;
    this.cursor = null;
  }

  setGeometry(geometry: TimelineGeometry) {
    this.geometry = geometry;
    this.timeMs = this.clampTime(this.timeMs);
    // A zoom has just moved the view without telling us, so its position has to be written again.
    this.knownScrollLeft = Number.NaN;
    this.renderView();
  }

  setViewportWidth(width: number) {
    if (width === this.viewportWidth) {
      return;
    }

    this.viewportWidth = width;
    this.knownScrollLeft = Number.NaN;
    this.renderView();
  }

  load(url: string) {
    this.setFailed(false);
    this.hasSource = true;
    this.timeMs = this.getTimeAtViewCentre(this.scroller?.scrollLeft ?? 0);
    this.seekPending = true;

    this.audio.addEventListener('playing', this.handlePlaying);
    this.audio.addEventListener('seeked', this.handleSeeked);
    this.audio.addEventListener('waiting', this.handleWaiting);
    this.audio.addEventListener('seeking', this.handleWaiting);
    this.audio.addEventListener('pause', this.handleStopped);
    this.audio.addEventListener('ended', this.handleStopped);
    this.audio.addEventListener('error', this.handleError);

    this.audio.src = url;
    this.renderView();
  }

  unload() {
    this.audio.removeEventListener('playing', this.handlePlaying);
    this.audio.removeEventListener('seeked', this.handleSeeked);
    this.audio.removeEventListener('waiting', this.handleWaiting);
    this.audio.removeEventListener('seeking', this.handleWaiting);
    this.audio.removeEventListener('pause', this.handleStopped);
    this.audio.removeEventListener('ended', this.handleStopped);
    this.audio.removeEventListener('error', this.handleError);

    this.pause();
    this.hasSource = false;
    this.audio.removeAttribute('src');
    this.audio.load();
  }

  toggle() {
    if (this.playing) {
      this.pause();
    } else {
      this.play();
    }
  }

  /**
   * Set while the user drags the view. Moving it while playing silences the song in place, and
   * letting go plays on from wherever the view was left.
   */
  setHolding(holding: boolean) {
    if (holding === this.holding) {
      return;
    }

    this.holding = holding;
    if (!holding && this.heldBySeek) {
      this.heldBySeek = false;
      if (this.playing) {
        this.audio.currentTime = Math.max(0, this.timeMs / 1000);
        this.seekPending = false;
        this.startAudio();
      }
    }
  }

  seek(timeMs: number) {
    this.timeMs = this.clampTime(timeMs);

    if (this.playing && this.holding) {
      if (!this.heldBySeek) {
        this.heldBySeek = true;
        this.cancelScrub();
        this.waitingForAudio = true;
        this.listener?.onInterrupt();
        this.audio.pause();
      }
      this.seekPending = true;
    } else if (this.playing) {
      // Holds the cursor where it was put, or the clock would carry on from the old position.
      this.waitingForAudio = true;
      this.listener?.onInterrupt();
      this.cancelScrub();
      this.scrubTimer = window.setTimeout(this.finishScrub, SCRUB_SETTLE_MS);
    } else {
      this.seekPending = true;
    }

    this.renderView();
  }

  private cancelScrub() {
    if (this.scrubTimer === null) {
      return false;
    }

    window.clearTimeout(this.scrubTimer);
    this.scrubTimer = null;
    return true;
  }

  private readonly finishScrub = () => {
    this.scrubTimer = null;
    this.audio.currentTime = Math.max(0, this.timeMs / 1000);
  };

  private play() {
    if (!this.hasSource || this.failed || this.playing) {
      return;
    }

    if (this.timeMs >= this.geometry.endTimeMs || this.audio.ended) {
      this.timeMs = this.geometry.startTimeMs;
      this.seekPending = true;
    }

    if (this.seekPending) {
      this.audio.currentTime = Math.max(0, this.timeMs / 1000);
      this.seekPending = false;
    }

    this.waitingForAudio = true;
    this.frame = requestAnimationFrame(this.tick);
    this.callbacks.onPlayingChange(true);
    this.startAudio();
  }

  private startAudio() {
    this.audio.play().catch((error: unknown) => {
      // Rejects with an AbortError when paused again before it started, which is not a failure.
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }

      console.error('[Timeline] Could not play audio:', error);
      this.setFailed(true);
      this.pause();
    });
  }

  private pause() {
    if (!this.playing) {
      return;
    }

    this.audio.pause();
    this.finishPlaying();
  }

  private finishPlaying() {
    this.heldBySeek = false;
    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
    }

    if (this.cancelScrub()) {
      this.seekPending = true;
    }

    if (!this.seekPending) {
      this.timeMs = this.clampTime(this.audio.currentTime * 1000);
    }

    this.listener?.onInterrupt();
    this.renderView();
    this.callbacks.onPlayingChange(false);
  }

  private anchorClock() {
    this.clockMediaMs = this.audio.currentTime * 1000;
    this.clockPerfMs = performance.now();
  }

  private readonly tick = (frameTimeMs: number) => {
    this.frame = requestAnimationFrame(this.tick);

    if (this.waitingForAudio || !this.settleResume()) {
      return;
    }

    // `currentTime` moves in uneven steps, which would show as a shaking timeline at high zoom.
    // The steady clock is what's drawn; the song only steers it.
    const drift = this.audio.currentTime * 1000 - this.readClock(performance.now());
    if (Math.abs(drift) > MAX_CLOCK_DRIFT_MS) {
      this.anchorClock();
    } else {
      this.clockMediaMs += drift * CLOCK_SLEW;
    }

    this.timeMs = Math.max(this.timeMs, this.readClock(frameTimeMs));

    if (this.timeMs >= this.geometry.endTimeMs) {
      this.timeMs = this.geometry.endTimeMs;
      this.seekPending = true;
      this.pause();
      return;
    }

    this.renderView();
    // After drawing, as a drag may have just moved the song (which interrupts instead).
    if (!this.waitingForAudio) {
      this.listener?.onFrame();
    }
  };

  /** Whether the song is playing for real, starting the clock the moment it is. */
  private settleResume() {
    const { resumeFrom } = this;
    if (!resumeFrom) {
      return true;
    }

    const nowMs = performance.now();
    const movedMs = this.audio.currentTime * 1000 - resumeFrom.mediaMs;
    if (movedMs < RESUME_SETTLE_MS && nowMs - resumeFrom.perfMs < RESUME_TIMEOUT_MS) {
      return false;
    }

    this.resumeFrom = null;
    this.anchorClock();
    return true;
  }

  private readClock(perfMs: number) {
    return this.clockMediaMs + (perfMs - this.clockPerfMs);
  }

  private clampTime(timeMs: number) {
    return Math.max(this.geometry.startTimeMs, Math.min(this.geometry.endTimeMs, timeMs));
  }

  private getCursorX(timeMs: number) {
    const { timelineWidth, startTimeMs, endTimeMs, originX } = this.geometry;
    const durationMs = Math.max(1, endTimeMs - startTimeMs);
    return originX + getTimelineX(timeMs, startTimeMs, durationMs, timelineWidth);
  }

  private getViewCentreX() {
    return Math.floor(this.viewportWidth / 2);
  }

  private getTimeAtViewCentre(scrollLeft: number) {
    const { timelineWidth, startTimeMs, endTimeMs, originX } = this.geometry;
    return getTimestampAtPlayhead(
      scrollLeft,
      this.getViewCentreX(),
      originX,
      timelineWidth,
      startTimeMs,
      endTimeMs
    );
  }

  private writeCursor(x: number) {
    if (this.cursor) {
      this.cursor.style.transform = `translate3d(${x}px, 0, 0)`;
    }
  }

  private renderView() {
    const { scroller } = this;
    if (!scroller || !this.cursor) {
      return;
    }

    // Rounded together with the scroll position, or the cursor would shake against it by a pixel.
    // A view that moves by fractions of a pixel takes the exact position, for an even glide.
    const exactX = this.getCursorX(this.timeMs);
    const cursorX = scroller.subpixel ? exactX : Math.round(exactX);
    const { timelineWidth, originX, endPaddingPx } = this.geometry;
    const maxScrollLeft = Math.max(0, originX + timelineWidth + endPaddingPx - this.viewportWidth);
    const scrollLeft = Math.max(0, Math.min(maxScrollLeft, cursorX - this.getViewCentreX()));

    if (scrollLeft !== this.knownScrollLeft) {
      scroller.scrollLeft = scrollLeft;
      this.knownScrollLeft = scrollLeft;
    }

    this.writeCursor(cursorX);
  }

  private readonly handleScroll = () => {
    const { scroller } = this;
    if (!scroller) {
      return;
    }

    const scrollLeft = scroller.scrollLeft;
    if (Math.abs(scrollLeft - this.knownScrollLeft) <= SCROLL_POSITION_TOLERANCE_PX) {
      return;
    }

    this.knownScrollLeft = scrollLeft;
    if (this.playing) {
      // Dragged while playing: the song moves with the view, picking up where it is let go.
      this.seek(this.getTimeAtViewCentre(scrollLeft));
      return;
    }

    this.timeMs = this.getTimeAtViewCentre(scrollLeft);
    this.seekPending = true;
    const exactX = this.getCursorX(this.timeMs);
    this.writeCursor(scroller.subpixel ? exactX : Math.round(exactX));
  };

  private readonly handlePlaying = () => {
    if (this.scrubTimer !== null) {
      return;
    }

    this.waitingForAudio = false;
    this.anchorClock();
    this.resumeFrom = { mediaMs: this.clockMediaMs, perfMs: this.clockPerfMs };
  };

  private readonly handleSeeked = () => {
    if (!this.audio.paused) {
      this.handlePlaying();
    }
  };

  private readonly handleWaiting = () => {
    this.waitingForAudio = true;
    this.listener?.onInterrupt();
  };

  private readonly handleStopped = () => {
    if (this.playing && this.audio.paused && !this.heldBySeek) {
      this.finishPlaying();
    }
  };

  private readonly handleError = () => {
    this.setFailed(true);
    this.pause();
  };

  private setFailed(failed: boolean) {
    if (this.failed !== failed) {
      this.failed = failed;
      this.callbacks.onFailedChange(failed);
    }
  }
}
