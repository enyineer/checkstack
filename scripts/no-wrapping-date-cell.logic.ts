/**
 * Guard logic: a table column that renders a date never lets it wrap.
 *
 * The traces list's "Started" column wrapped one date over five lines, because
 * a formatted date has spaces and a narrow flex column breaks it at every one.
 * A `cell:` of a table column that formats a date must be `<DateTimeText>` or
 * carry `whitespace-nowrap` (on the cell's element or its `cellClassName`).
 *
 * Pure and file-system free so the detector is unit-tested.
 */

export interface WrappingDateCell {
  file: string;
  /** 1-based line of the `cell:` property. */
  line: number;
}

const DATE_CALL = /\bformatDate(?:Time)?\(/;
const NO_WRAP = /whitespace-nowrap|nowrap|<DateTimeText\b/;
const CELL = /^\s*cell:\s/;
const COLUMN_END = /^\s*\},?\s*$/;

export function findWrappingDateCells({
  file,
  source,
}: {
  file: string;
  source: string;
}): WrappingDateCell[] {
  const lines = source.split("\n");
  const offenders: WrappingDateCell[] = [];
  for (const [index, text] of lines.entries()) {
    if (!CELL.test(text)) continue;
    // The column object: from a few lines above (cellClassName) to its closing brace.
    let end = index;
    while (end < lines.length - 1 && !COLUMN_END.test(lines[end + 1] ?? "")) end++;
    const body = lines.slice(index, end + 1).join("\n");
    if (!DATE_CALL.test(body)) continue;
    const head = lines.slice(Math.max(0, index - 6), index).join("\n");
    const columnStart = head.slice(head.includes("{") ? head.lastIndexOf("{") : 0);
    if (NO_WRAP.test(body) || NO_WRAP.test(columnStart)) continue;
    offenders.push({ file, line: index + 1 });
  }
  return offenders;
}
