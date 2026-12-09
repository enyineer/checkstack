import type { BlockingIssue } from "./blocking-issues";

const FIELD_ELEMENT_IDS = { name: "name", runAs: "runAs" } as const;

/**
 * Bring the surface owning a blocker into view. A field blocker focuses its
 * input; a definition blocker scrolls to and focuses the first card that
 * shows an error (cards flag themselves with `data-has-errors`).
 *
 * Returns the element that received focus, if any.
 */
export function focusBlocker({
  blocker,
  root = document,
}: {
  blocker: BlockingIssue;
  root?: ParentNode;
}): HTMLElement | undefined {
  const element =
    blocker.target.kind === "field"
      ? root.querySelector(`#${FIELD_ELEMENT_IDS[blocker.target.field]}`)
      : (root
          .querySelector("[data-has-errors='true']")
          ?.querySelector("button") ?? undefined);
  if (!(element instanceof HTMLElement)) return undefined;
  element.scrollIntoView?.({ block: "center" });
  element.focus();
  return element;
}
