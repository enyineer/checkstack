/**
 * PURE: whether the Overview still shows its skeleton. The cards are revealed
 * together, so one that reports it is loading holds them back. Reporting is
 * optional: a card that never does counts as settled once it rendered something,
 * or after a short wait when it renders nothing.
 */
export function overviewPending({
  cardIds,
  reported,
  loadingIds,
  rendered,
  silenceElapsed,
  graceElapsed,
}: {
  cardIds: readonly string[];
  /** Cards that reported their state at least once. */
  reported: ReadonlySet<string>;
  /** Cards that last reported they are loading. */
  loadingIds: ReadonlySet<string>;
  /** Cards that put something on the page. */
  rendered: ReadonlySet<string>;
  silenceElapsed: boolean;
  graceElapsed: boolean;
}): boolean {
  if (graceElapsed) return false;
  return cardIds.some((id) =>
    reported.has(id)
      ? loadingIds.has(id)
      : !rendered.has(id) && !silenceElapsed,
  );
}
