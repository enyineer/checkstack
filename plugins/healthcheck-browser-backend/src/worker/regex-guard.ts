import { MAX_PATTERN_INPUT_CHARS } from "./constants";

/**
 * Guards user-written regular expressions against catastrophic backtracking.
 *
 * The step model only compile-validates a pattern (up to 500 characters), and a
 * pattern such as `(a+)+$` can pin a CPU for minutes on a short input. JavaScript
 * regexes cannot be interrupted, so the guard is static: a pattern is refused
 * when it contains a construct that can backtrack exponentially or
 * polynomially, and every input is cut to a fixed length first.
 *
 * Refused constructs:
 * - a quantified group that itself contains an unbounded or large quantifier
 *   (`(a+)+`, `(a*)*`, `(a|b+){2,}`): nested repetition;
 * - a quantified group with an alternation whose branches can match the same
 *   text (`(a|a)*`, `(\w|\d)+`, `(a|ab)+`);
 * - two adjacent unbounded repetitions of overlapping classes (`\d+\d+`,
 *   `.*.*`, `\w+\w*`): polynomial blow-up;
 * - back-references (`\1`, `\k<name>`), which are not regular at all.
 *
 * This is deliberately conservative: a safe-but-unusual pattern may be refused,
 * and the message says how to rewrite it. It is not a full proof of safety, so
 * the host kill on the run budget stays the backstop.
 */

export type RegexAssessment =
  | { safe: true }
  | { safe: false; reason: string };

interface GroupFrame {
  /** An unbounded or large quantifier appeared inside this group. */
  hasRepeat: boolean;
  /** Branches of the group seen so far (their first atoms). */
  branchStarts: string[];
  /** The first atom of the branch being read. */
  currentStart: string | undefined;
  /** The group has an alternation. */
  hasAlternation: boolean;
}

const LARGE_BOUND = 10;

function isUnbounded({ quantifier }: { quantifier: string }): boolean {
  if (quantifier.startsWith("*") || quantifier.startsWith("+")) return true;
  const match = /^\{(\d+)(?:,(\d*))?\}/.exec(quantifier);
  if (!match) return false;
  const min = Number(match[1]);
  const maxText = match[2];
  if (maxText === undefined) return min > LARGE_BOUND;
  if (maxText === "") return true;
  return Number(maxText) > LARGE_BOUND;
}

/** The quantifier text starting at `index` (`*`, `+?`, `{2,5}`), or "". */
function quantifierAt({
  source,
  index,
}: {
  source: string;
  index: number;
}): string {
  const ch = source[index];
  if (ch === "*" || ch === "+" || ch === "?") {
    return source[index + 1] === "?" ? `${ch}?` : ch;
  }
  if (ch === "{") {
    const match = /^\{\d+(?:,\d*)?\}\??/.exec(source.slice(index));
    return match ? match[0] : "";
  }
  return "";
}

/** A coarse class key: atoms with the same key overlap. */
function classKey({ atom }: { atom: string }): string {
  if (atom === "." || atom === String.raw`\S` || atom === "[^]") return "any";
  if (atom === String.raw`\w` || atom === String.raw`\d`) return atom === String.raw`\d` ? "digit" : "word";
  if (atom === String.raw`\s`) return "space";
  if (atom.length === 1) return `lit:${atom}`;
  return atom;
}

/** Whether two class keys can match a common character. */
function overlaps({ a, b }: { a: string; b: string }): boolean {
  if (a === b) return true;
  if (a === "any" || b === "any") return true;
  const pair = new Set([a, b]);
  if (pair.has("word") && pair.has("digit")) return true;
  if (a.startsWith("lit:") && (b === "word" || b === "digit")) {
    return /[\w]/.test(a.slice(4)) && (b === "word" || /\d/.test(a.slice(4)));
  }
  if (b.startsWith("lit:") && (a === "word" || a === "digit")) {
    return /[\w]/.test(b.slice(4)) && (a === "word" || /\d/.test(b.slice(4)));
  }
  return false;
}

/** Assess one pattern. Pure; never throws. */
export function assessRegex({
  source,
  flags,
}: {
  source: string;
  flags?: string;
}): RegexAssessment {
  try {
    new RegExp(source, flags);
  } catch {
    return { safe: false, reason: "The pattern is not a valid regular expression." };
  }
  if (/\\[1-9]|\\k</.test(source)) {
    return {
      safe: false,
      reason:
        "Back-references can backtrack without limit. Remove the back-reference.",
    };
  }

  const stack: GroupFrame[] = [];
  const top = (): GroupFrame | undefined => stack.at(-1);
  let inClass = false;
  /** The previous atom's class key and whether it was repeated without bound. */
  let previous: { key: string; unbounded: boolean } | undefined;

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]!;
    if (inClass) {
      if (ch === "\\") i += 1;
      else if (ch === "]") {
        inClass = false;
        // A class followed by a quantifier is handled below as an atom.
        const quantifier = quantifierAt({ source, index: i + 1 });
        const unbounded = isUnbounded({ quantifier });
        const key = "class";
        if (unbounded) {
          const frame = top();
          if (frame) frame.hasRepeat = true;
        }
        previous = { key, unbounded };
        i += quantifier.length;
      }
      continue;
    }
    if (ch === "\\") {
      const atom = source.slice(i, i + 2);
      i += 1;
      const quantifier = quantifierAt({ source, index: i + 1 });
      const unbounded = isUnbounded({ quantifier });
      const key = classKey({ atom });
      if (unbounded) {
        if (previous?.unbounded && overlaps({ a: previous.key, b: key })) {
          return {
            safe: false,
            reason:
              "Two repeated parts that match the same characters in a row can backtrack heavily. Merge them into one.",
          };
        }
        const frame = top();
        if (frame) frame.hasRepeat = true;
      }
      const frame = top();
      if (frame && frame.currentStart === undefined) frame.currentStart = key;
      previous = { key, unbounded };
      i += quantifier.length;
      continue;
    }
    if (ch === "[") {
      inClass = true;
      continue;
    }
    if (ch === "(") {
      stack.push({
        hasRepeat: false,
        branchStarts: [],
        currentStart: undefined,
        hasAlternation: false,
      });
      // Skip a group prefix: `(?:`, `(?=`, `(?<name>`.
      if (source[i + 1] === "?") {
        const prefix = /^\?(?::|=|!|<=|<!|<[A-Za-z_][\w]*>)/.exec(source.slice(i + 1));
        if (prefix) i += prefix[0].length;
      }
      previous = undefined;
      continue;
    }
    if (ch === "|") {
      const frame = top();
      if (frame) {
        frame.hasAlternation = true;
        if (frame.currentStart !== undefined) {
          frame.branchStarts.push(frame.currentStart);
        }
        frame.currentStart = undefined;
      }
      previous = undefined;
      continue;
    }
    if (ch === ")") {
      const frame = stack.pop();
      const quantifier = quantifierAt({ source, index: i + 1 });
      const repeated = quantifier !== "" && quantifier[0] !== "?";
      const unbounded = isUnbounded({ quantifier });
      if (frame && frame.currentStart !== undefined) {
        frame.branchStarts.push(frame.currentStart);
      }
      if (frame && repeated && unbounded) {
        if (frame.hasRepeat) {
          return {
            safe: false,
            reason:
              "A repeated group that itself contains a repeat (like (a+)+) can backtrack without limit. Rewrite it without the nested repeat.",
          };
        }
        if (frame.hasAlternation) {
          const keys = frame.branchStarts;
          const duplicate = keys.some(
            (key, index) =>
              keys.some((other, otherIndex) => otherIndex !== index && overlaps({ a: key, b: other })) ,
          );
          if (duplicate) {
            return {
              safe: false,
              reason:
                String.raw`A repeated group whose alternatives can match the same text (like (a|a)* or (\w|\d)+) can backtrack without limit. Make the alternatives distinct.`,
            };
          }
        }
      }
      const outer = top();
      if (outer) {
        if (frame?.hasRepeat || unbounded) outer.hasRepeat = true;
        if (outer.currentStart === undefined) outer.currentStart = "group";
      }
      previous = { key: "group", unbounded: repeated && unbounded };
      i += quantifier.length;
      continue;
    }
    // A plain atom (literal or `.`), optionally quantified.
    const quantifier = quantifierAt({ source, index: i + 1 });
    if (quantifier !== "" && /[*+?{]/.test(ch)) continue;
    const unbounded = isUnbounded({ quantifier });
    const key = classKey({ atom: ch });
    if (unbounded) {
      if (previous?.unbounded && overlaps({ a: previous.key, b: key })) {
        return {
          safe: false,
          reason:
            "Two repeated parts that match the same characters in a row can backtrack heavily. Merge them into one.",
        };
      }
      const frame = top();
      if (frame) frame.hasRepeat = true;
    }
    const frame = top();
    if (frame && frame.currentStart === undefined) frame.currentStart = key;
    previous = { key, unbounded };
    i += quantifier.length;
  }
  return { safe: true };
}

/** Cut an input to the length a pattern may ever see. */
export function boundPatternInput({ text }: { text: string }): string {
  return text.length > MAX_PATTERN_INPUT_CHARS
    ? text.slice(0, MAX_PATTERN_INPUT_CHARS)
    : text;
}

/**
 * Test a pattern against a text. The pattern must have passed
 * {@link assessRegex}; the input is bounded either way.
 */
export function testPattern({
  source,
  flags,
  text,
}: {
  source: string;
  flags?: string;
  text: string;
}): boolean {
  // `g` and `y` make `test` stateful across calls; strip them for a one-shot test.
  const stateless = (flags ?? "").replaceAll(/[gy]/g, "");
  return new RegExp(source, stateless).test(boundPatternInput({ text }));
}
