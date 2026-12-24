/** The part of an element the outline needs. */
interface Highlightable {
  dataset: DOMStringMap;
}

/**
 * Outline a deep-linked target for a moment. The returned function ends it at
 * once: call it when another target takes over before the time is up, or the
 * outline of the previous one stays for good.
 */
export function highlightForAWhile({
  element,
  durationMs,
}: {
  element: Highlightable;
  durationMs: number;
}): () => void {
  element.dataset.settingsHighlight = "true";
  const end = () => {
    clearTimeout(timer);
    delete element.dataset.settingsHighlight;
  };
  const timer = setTimeout(end, durationMs);
  return end;
}
