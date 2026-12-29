export const LABEL_WIDTH = 208;
export const ROW_HEIGHT = 44;
export const HITSOUND_ROW_HEIGHT = 100;
export const TIMELINE_VIEW_MODE_TRANSITION_MS = 220;
export const TIMELINE_VIEW_MODE_TRANSITION_EASING = 'cubic-bezier(0.2, 0, 0, 1)';
export const HIDDEN_ROW_HEIGHT = 36;
export const HIDDEN_ROW_VERTICAL_PADDING = 6;
export const AXIS_HEIGHT = 30;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 24;
export const MAX_AXIS_PRECISION_ZOOM = 6;
export const TIMING_SAMPLES_PER_BEAT = 48;
export const MIN_TIMELINE_WIDTH = 1400;

export const TIMELINE_SCROLL_TICK_STEP_OPTIONS = [2, 4, 8, 16, 32] as const;
export type TimelineScrollTickStep = (typeof TIMELINE_SCROLL_TICK_STEP_OPTIONS)[number];
/**
 * How wide one canvas of a row is. Narrow enough that redrawing the ones in sight (a zoom step)
 * stays quick, as those off screen wait for idle time; wide enough that scrolling seldom needs new ones.
 */
export const MAX_TIMELINE_CANVAS_TILE_WIDTH = 1024;
export const CIRCLE_OBJECT_RADIUS = 16.0;
export const TAIKO_CIRCLE_RADIUS = 12.0;
export const TAIKO_FINISHER_CIRCLE_RADIUS = 16.0;
export const TAIKO_SPINNER_RADIUS = 10.0;
export const REVERSE_ARROW_ICON_SIZE = 6.2;
export const SLIDER_TICK_DOT_RADIUS = 2;
export const TIMELINE_INTERVAL_STEPS_MS = [
  1000, 2000, 3000, 5000, 10000, 15000, 30000, 60000, 120000, 300000,
];
