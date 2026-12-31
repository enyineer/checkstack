/**
 * Where a dialog sits in the viewport.
 *
 * - `center` (default): vertically centered. Fine for dialogs whose height never
 *   changes while open.
 * - `top`: pinned near the top edge. Use for a dialog whose content grows after
 *   it opens (a picker loading its list, a section appearing): a centered dialog
 *   re-centers on every height change, so the controls under the pointer move
 *   between mouse-down and mouse-up and the click lands on the wrong element
 *   (or on nothing). A top-anchored dialog only grows downwards.
 */
export type DialogAnchor = "center" | "top";

/** Classes of the fixed wrapper that positions the dialog content. */
export function dialogWrapperClass({
  anchor,
}: {
  anchor: DialogAnchor;
}): string {
  return anchor === "top"
    ? "fixed inset-0 z-50 flex items-start justify-center p-4 pt-[8dvh] pointer-events-none"
    : "fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none";
}
