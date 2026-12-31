import type { AnchorStatus } from "./highlight.logic";

type Presentation = "docked" | "sheet" | "bottom-dock";

/**
 * Whether the dock folds away when "Show me where" is pressed: on a phone the
 * tour would cover the very thing it points at, so it collapses to one row.
 * Beside the page (docked column) or as a modal sheet it is left alone. Pure.
 */
export function dockAfterShow({
  presentation,
}: {
  presentation: Presentation;
}): boolean {
  return presentation === "bottom-dock";
}

/**
 * What the dock does once the look finished. A found element keeps the dock as
 * it is (`undefined`); a missing one opens it again, because the explanation
 * ("This is on another page.") lives in the step, not on the collapsed row. Pure.
 */
export function dockAfterStatus({
  presentation,
  status,
}: {
  presentation: Presentation;
  status: AnchorStatus;
}): boolean | undefined {
  if (presentation !== "bottom-dock") return undefined;
  return status === "missing" ? false : undefined;
}
