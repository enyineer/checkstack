/**
 * Linear-time building blocks for parsing a stack-frame line
 * (`at fn (file:12:34)`, `fn@file:12:34`).
 *
 * The frame regexes these replace (`/^\s*at\s+(?:async\s+)?(.+?)\s+\((.+?):\d+:\d+\)\s*$/`
 * and friends) chain lazy captures through whitespace runs, which backtracks
 * polynomially on a crafted line (an error message is free text and becomes
 * part of the stack). The parsers built from these helpers make the same
 * captures in one pass.
 */

const LINE_TERMINATORS = "\n\r\u2028\u2029";

/** Whether a single character is matched by the regex `\s`. */
export function isRegexWhitespace(char: string): boolean {
  return /\s/.test(char);
}

/** Whether a single character is NOT matched by the regex `.` (a line terminator). */
export function isLineTerminator(char: string): boolean {
  return char !== "" && LINE_TERMINATORS.includes(char);
}

function isDigit(char: string): boolean {
  return char >= "0" && char <= "9";
}

/**
 * Where the `:<line>:<column>` tail of a frame starts: the index of the first
 * `:` of `:\d+:\d+` followed by `)` (`paren: "required"`), an optional `)`
 * (`"optional"`) or nothing (`"none"`), then only whitespace to the end.
 * `-1` when the line has no such tail. The tail is unique, so a lazy
 * `(.+?)` before it always ends here.
 */
export function lineColumnTailStart({
  line,
  paren,
}: {
  line: string;
  paren: "required" | "optional" | "none";
}): number {
  let end = line.length;
  while (end > 0 && isRegexWhitespace(line.charAt(end - 1))) end--;
  if (paren !== "none" && line.charAt(end - 1) === ")") end--;
  else if (paren === "required") return -1;
  let start = end;
  while (start > 0 && isDigit(line.charAt(start - 1))) start--;
  if (start === end || line.charAt(start - 1) !== ":") return -1;
  const columnColon = start - 1;
  start = columnColon;
  while (start > 0 && isDigit(line.charAt(start - 1))) start--;
  if (start === columnColon || line.charAt(start - 1) !== ":") return -1;
  return start - 1;
}

/** The index of the last line terminator before `end`, or `-1`. */
export function lastLineTerminatorBefore({ line, end }: { line: string; end: number }): number {
  for (let index = end - 1; index >= 0; index--) {
    if (isLineTerminator(line.charAt(index))) return index;
  }
  return -1;
}
