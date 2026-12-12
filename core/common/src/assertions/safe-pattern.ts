import { extractErrorMessage } from "../error-utils";
/**
 * Bounds for user-authored regular expressions in assertion rules.
 *
 * JavaScript regexes backtrack and cannot be interrupted, so a hostile or
 * careless pattern over a large response body can stall a worker. Two bounds
 * keep `matches` predictable:
 *
 * 1. At SAVE time a pattern must compile, be at most {@link MAX_PATTERN_LENGTH}
 *    characters, and avoid the constructs that cause catastrophic backtracking
 *    (a repeated group that itself contains a repetition, e.g. `(a+)+`, and
 *    backreferences).
 * 2. At RUN time the same check runs again (a stored pattern from before this
 *    rule is reported as a rule error, not executed), and the text a pattern
 *    is tested against is cut to {@link MAX_PATTERN_INPUT_CHARS}.
 */

export const MAX_PATTERN_LENGTH = 500;
/** Matching input bound: 64 KiB of text, the same as the captured body. */
export const MAX_PATTERN_INPUT_CHARS = 64 * 1024;

const QUANTIFIER_START = new Set(["*", "+", "?", "{"]);

/** Whether text at `index` starts a quantifier (`*`, `+`, `?`, `{n}`...). */
function quantifierAt(pattern: string, index: number): boolean {
  const ch = pattern[index];
  if (ch === undefined || !QUANTIFIER_START.has(ch)) return false;
  if (ch !== "{") return true;
  return /^\{\d+(,\d*)?\}/.test(pattern.slice(index));
}

/**
 * Whether the quantifier at `index` repeats: more than once, or (with
 * `unboundedOnly`) without an upper bound (`*`, `+`, `{n,}`).
 */
function repeatsAt(
  pattern: string,
  index: number,
  unboundedOnly = false,
): boolean {
  const ch = pattern[index];
  if (ch === "*" || ch === "+") return true;
  if (ch === "{") {
    const match = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(index));
    if (!match) return false;
    if (match[2] === undefined) return !unboundedOnly && Number(match[1]) > 1;
    if (match[3] === "") return true;
    return !unboundedOnly && Number(match[3]) > 1;
  }
  return false;
}

/**
 * Structural safety scan. Returns a reason when the pattern uses a construct
 * that can backtrack catastrophically, otherwise undefined.
 */
export function findUnsafePatternConstruct(pattern: string): string | undefined {
  // Stack of open groups: whether a repeating quantifier occurred inside.
  const groups: boolean[] = [];
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "\\") {
      const next = pattern[i + 1];
      if (next !== undefined && /[1-9]/.test(next)) {
        return String.raw`backreferences (\1) are not supported`;
      }
      if (next === "k" && pattern[i + 2] === "<") {
        return String.raw`named backreferences (\k<name>) are not supported`;
      }
      i += 1;
      continue;
    }
    if (inClass) {
      if (ch === "]") inClass = false;
      continue;
    }
    if (ch === "[") {
      inClass = true;
      continue;
    }
    if (ch === "(") {
      groups.push(false);
      continue;
    }
    if (ch === ")") {
      const hadRepeat = groups.pop() ?? false;
      if (hadRepeat && repeatsAt(pattern, i + 1)) {
        return "a repeated group that contains a repetition, like (a+)+, can be extremely slow";
      }
      // The group (with any quantifier) counts as a repetition for its parent.
      if (groups.length > 0 && (hadRepeat || repeatsAt(pattern, i + 1, true))) {
        groups[groups.length - 1] = true;
      }
      continue;
    }
    if (
      groups.length > 0 &&
      quantifierAt(pattern, i) &&
      repeatsAt(pattern, i, true)
    ) {
      groups[groups.length - 1] = true;
    }
  }
  return undefined;
}

/**
 * Validate a rule pattern. Returns a user-facing problem (with the fix), or
 * undefined when the pattern is safe to run.
 */
export function checkRulePattern(pattern: string): string | undefined {
  if (pattern.length > MAX_PATTERN_LENGTH) {
    return `The pattern is longer than ${MAX_PATTERN_LENGTH} characters; shorten it.`;
  }
  try {
    new RegExp(pattern);
  } catch (error) {
    return `Invalid pattern: ${extractErrorMessage(error)}`;
  }
  const unsafe = findUnsafePatternConstruct(pattern);
  if (unsafe) return `Pattern not allowed: ${unsafe}. Simplify the pattern.`;
  return undefined;
}
