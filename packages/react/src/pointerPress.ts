/**
 * Tracks whether a primary-button pointer press is in progress anywhere on the
 * page, so a blur caused by the press can hold back its error until the press
 * is over.
 *
 * Why: pressing on Submit blurs the field above it. If that field's error
 * appears at once, the layout shifts, the button moves from under the pointer,
 * `mouseup` lands elsewhere, and the browser fires `click` on an ancestor
 * instead of the button, so nothing is submitted. Revealing the error once the
 * `click` has been dispatched cannot change which element receives it.
 *
 * A press is `active` from `pointerdown` until the `click` that ends it. It
 * also ends when no `click` follows: after `pointerup`, `pointercancel`,
 * `dragend`, `contextmenu` or a window blur, it waits `PRESS_SETTLE_MS` (touch
 * browsers send their compatibility mouse events, and with them the focus
 * change, after `pointerup`) and then ends anyway. The listeners for the end of
 * a press exist only while one is in progress, and none of them stops or
 * prevents an event. A key press ends it at once, before the key's own focus
 * change, so a lost `pointerup` cannot delay the error of a field left with Tab.
 */

/** How long after the pointer is released a press waits for its `click` before ending anyway. */
export const PRESS_SETTLE_MS = 350;

type Phase = 'idle' | 'pressed' | 'settling';

let phase: Phase = 'idle';
let retained = 0;
let settleTimer: ReturnType<typeof setTimeout> | undefined;
const callbacks = new Set<() => void>();

/** Events that mean the pointer was released or the press can no longer end on its own. */
const RELEASE_EVENTS = ['pointerup', 'pointercancel', 'dragend', 'contextmenu'] as const;

function onPointerDown(event: PointerEvent) {
  // Only the primary button produces a `click`; other buttons open menus that can swallow `pointerup`.
  if (event.button !== 0) return;
  clearTimeout(settleTimer);
  if (phase === 'idle') listen();
  phase = 'pressed';
}

function onRelease() {
  if (phase !== 'pressed') return;
  phase = 'settling';
  settleTimer = setTimeout(end, PRESS_SETTLE_MS);
}

function onMove(event: PointerEvent) {
  // A button released where no `pointerup` reached us (outside the window or an iframe).
  if (event.buttons === 0) onRelease();
}

function listen() {
  for (const type of RELEASE_EVENTS) document.addEventListener(type, onRelease, true);
  document.addEventListener('pointermove', onMove, true);
  document.addEventListener('click', end);
  document.addEventListener('keydown', end, true);
  window.addEventListener('blur', onRelease);
}

function unlisten() {
  for (const type of RELEASE_EVENTS) document.removeEventListener(type, onRelease, true);
  document.removeEventListener('pointermove', onMove, true);
  document.removeEventListener('click', end);
  document.removeEventListener('keydown', end, true);
  window.removeEventListener('blur', onRelease);
}

/** Ends the press and runs what was waiting for it. */
function end() {
  if (phase === 'idle') return;
  clearTimeout(settleTimer);
  phase = 'idle';
  unlisten();
  const waiting = [...callbacks];
  callbacks.clear();
  for (const callback of waiting) callback();
}

/**
 * Starts tracking presses until the returned function is called. Calls nest:
 * the listener is shared by every form on the page and removed with the last.
 * Call it from an effect, never during render, so it is safe on the server.
 */
export function retainPressTracking(): () => void {
  if (retained++ === 0) document.addEventListener('pointerdown', onPointerDown, true);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--retained > 0) return;
    document.removeEventListener('pointerdown', onPointerDown, true);
    if (phase !== 'idle') {
      clearTimeout(settleTimer);
      phase = 'idle';
      unlisten();
    }
    callbacks.clear();
  };
}

/** Whether a primary-button press is in progress (see the file comment). */
export function isPressActive(): boolean {
  return phase !== 'idle';
}

/**
 * Runs `callback` once when the press in progress ends, or at once when there
 * is none. Returns a function that cancels it.
 */
export function afterPress(callback: () => void): () => void {
  if (phase === 'idle') {
    callback();
    return () => {};
  }
  callbacks.add(callback);
  return () => {
    callbacks.delete(callback);
  };
}
