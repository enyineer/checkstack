/**
 * A textarea that edits a list, one entry per line. The stored list has no
 * empty entries, so the text being typed is kept apart: rebuilding it from the
 * list would swallow the line break that starts the next entry.
 */

/** The entries of `text`: one per line, trimmed, without empty lines. */
export function linesOf({ text }: { text: string }): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * The text to show: the draft while it still says what the list says, else the
 * list (it was changed from outside, e.g. by undo or the YAML editor).
 */
export function lineListText({
  draft,
  lines,
}: {
  draft: string | undefined;
  lines: ReadonlyArray<string>;
}): string {
  const list = lines.join("\n");
  return draft !== undefined && linesOf({ text: draft }).join("\n") === list
    ? draft
    : list;
}
