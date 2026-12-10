/** One inline markdown link `[label](target)`. */
export interface MarkdownLink {
  label: string;
  target: string;
}

/**
 * Replace every inline markdown link `[label](target)` in linear time.
 *
 * Exactly the matches of `/\[([^\]]+)\]\(([^)]+)\)/g` (label: no `]`, at least
 * one character; target: no `)`, at least one character), found left to right
 * without overlap. That regex retries at every `[` and scans to the end each
 * time, so text with many `[` and no `]` costs quadratic time (polynomial
 * ReDoS, CodeQL js/polynomial-redos). This scanner visits each character a
 * bounded number of times.
 *
 * `replace` returns the replacement text, or `undefined` to reject the link
 * and keep it verbatim (the same as a regex whose target pattern does not
 * match that target).
 */
export function replaceMarkdownLinks({
  text,
  replace,
}: {
  text: string;
  replace: (link: MarkdownLink) => string | undefined;
}): string {
  let out = "";
  // `text[0, emitted)` is already in `out`.
  let emitted = 0;
  // No link can start before `from`; it is also where the next `]` search starts.
  let from = 0;
  // The first `[` at or after `from` (cached so each character is scanned once).
  let open = -1;
  for (;;) {
    const close = text.indexOf("]", from);
    if (close === -1) break;
    if (open < from) open = text.indexOf("[", from);
    if (open === -1) break;
    // Every `[` in [open, close) shares this `]`, so they all match or fail
    // together; the leftmost one wins.
    if (open < close - 1 && text.charAt(close + 1) === "(") {
      const end = text.indexOf(")", close + 2);
      // No `)` after this `](` means no later link can close either.
      if (end === -1) break;
      if (end > close + 2) {
        const replacement = replace({
          label: text.slice(open + 1, close),
          target: text.slice(close + 2, end),
        });
        if (replacement !== undefined) {
          out += text.slice(emitted, open) + replacement;
          emitted = end + 1;
          from = end + 1;
          continue;
        }
      }
    }
    from = close + 1;
  }
  return emitted === 0 ? text : out + text.slice(emitted);
}
