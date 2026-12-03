/**
 * True when an Escape keydown is aimed at an OPEN inline popup (a combobox
 * whose suggestion list is showing). Radix dialogs/sheets listen for Escape on
 * the document in the CAPTURE phase - before the focused input can handle it -
 * so without this check one Escape meant to close a suggestion list closes the
 * whole dialog/sheet (and the next keystrokes land in another field).
 * Inline popups mark their input `role="combobox"` + `aria-expanded="true"`
 * while open; the dialog then leaves Escape to them.
 */
export function isEscapeOwnedByOpenCombobox(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") return false;
  return (target as Element).closest('[role="combobox"][aria-expanded="true"]') !== null;
}
