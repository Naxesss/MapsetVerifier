import { AXIS_HEIGHT } from '../../constants.ts';

/** Height of the timing sections under the time axis. */
export const SECTION_STRIP_HEIGHT = 22;
/** Height of the time axis and timing sections above the rows. */
export const RIBBON_HEIGHT = AXIS_HEIGHT + SECTION_STRIP_HEIGHT + 8;
/** Width of the moment column docked at the right. */
export const DOCK_WIDTH = 220;
/** Space between two rows, less than in the Objects timeline so a whole set fits a small window. */
export const ROW_GAP = 4;

/** The colours the window adds to the app's own: the row in focus and what differs. */
export const HITSOUND_WINDOW_COLORS = {
  focusAccent: '#53e383',
  difference: '#99ccff',
  dimmed: '#8695ab',
  text: '#c5cad3',
  file: '#a3adbd',
} as const;

/** Whether Esc belongs to an open dropdown or dialog, which should close before anything else. */
export function isEscapeForPopup(target: EventTarget | null) {
  return (
    target instanceof Element &&
    !!target.closest(
      '[role="dialog"], [role="listbox"], [aria-expanded="true"], [data-expanded="true"]'
    )
  );
}
