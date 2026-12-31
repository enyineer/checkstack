import type React from "react";

/** How far the pointer may travel between press and release and still mean this button. */
const STEADY_PX = 8;

/**
 * `onPointerDown` of a button that must not lose a press. Pressing it takes the
 * focus from a field; a field that then shows its error pushes the button away
 * from under the pointer, and the browser sends no click. The pointer stayed
 * where it was, so the press still counts.
 */
export function steadyPress(event: React.PointerEvent<HTMLButtonElement>): void {
  // A finger has one target from touch to click: the page cannot move under it.
  if (event.button !== 0 || event.pointerType === "touch") return;
  const { currentTarget: button, clientX, clientY, pointerId } = event;
  const ended = new AbortController();
  const options = { signal: ended.signal, capture: true };
  const release = (up: PointerEvent) => {
    if (up.pointerId !== pointerId) return;
    ended.abort();
    const steady = Math.hypot(up.clientX - clientX, up.clientY - clientY) <= STEADY_PX;
    // Released on the button: the browser sends the click itself.
    const onButton = up.target instanceof Node && button.contains(up.target);
    if (steady && !onButton && button.isConnected) button.click();
  };
  globalThis.addEventListener("pointerup", release, options);
  globalThis.addEventListener("pointercancel", () => ended.abort(), options);
}
