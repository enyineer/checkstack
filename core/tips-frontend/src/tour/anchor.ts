import { TOUR_ANCHOR_ATTRIBUTE } from "@checkstack/tips-common";

/**
 * Spread onto the real element a tour step points at:
 * `<Button {...tourAnchor("incident.create")}>`. The id must be named by a
 * chapter step (`check:tour` fails on an anchor no chapter uses, and on a step
 * anchor no component renders).
 */
export function tourAnchor(anchor: string): { "data-tour": string } {
  return { [TOUR_ANCHOR_ATTRIBUTE]: anchor } as { "data-tour": string };
}

/**
 * The element a step's anchor names, if it is on the page and visible. A nav
 * entry can exist twice (docked sidebar and rail); the first one with a layout
 * box wins.
 */
export function findAnchorElement({
  anchor,
  root,
}: {
  anchor: string;
  root: ParentNode;
}): HTMLElement | undefined {
  const escaped = anchor.replaceAll("\\", "\\\\").replaceAll('"', String.raw`\"`);
  const candidates = root.querySelectorAll<HTMLElement>(
    `[${TOUR_ANCHOR_ATTRIBUTE}="${escaped}"]`,
  );
  for (const element of candidates) {
    if (element.getClientRects().length > 0) return element;
  }
  return undefined;
}
