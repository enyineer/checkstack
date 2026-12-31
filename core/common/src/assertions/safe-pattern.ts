/**
 * Bounds for user-authored regular expressions: assertion rules, a flow's regex
 * extract and the trace-id rules of a log stream.
 *
 * A pattern runs in the process that serves the API and sends the alerts, so no
 * pattern may block it. Which patterns `RegExp` can run quickly cannot be told
 * from how they look (`error.*code.*timeout` is an ordinary rule and takes
 * minutes on a long line), so user patterns never run in `RegExp`: they run in
 * {@link compileLinearRegex}, whose work grows with the text and stops at a
 * limit. On top of that:
 *
 * 1. At SAVE time a pattern must compile, be at most {@link MAX_PATTERN_LENGTH}
 *    characters and have no backreference, the one construct that needs
 *    unbounded work in any engine.
 * 2. At RUN time the same check runs again and the text is cut to
 *    {@link MAX_PATTERN_INPUT_CHARS}. A pattern that cannot run is reported as
 *    a rule error.
 */
import { extractErrorMessage } from "../error-utils";
import {
  compileLinearRegex,
  DEFAULT_PATTERN_STEPS,
  type LinearRegex,
  type PatternBudget,
  PatternLimitError,
  type PatternMatch,
} from "./linear-regex";

export const MAX_PATTERN_LENGTH = 500;
/** Matching input bound: 64 KiB of text, the same as the captured body. */
export const MAX_PATTERN_INPUT_CHARS = 64 * 1024;
/** Steps all patterns of one rule set share: about a second of work. */
const PATTERN_STEPS_PER_RUNNER = 50_000_000;

/** A compiled user pattern, or why it cannot be used. */
export type UserPattern =
  | { regex: LinearRegex; problem?: undefined; tooBig?: undefined }
  | {
      regex?: undefined;
      problem: string;
      /** The pattern is well formed but too big to run: older versions stored such patterns. */
      tooBig?: boolean;
    };

/** Compile a user pattern; `problem` is a sentence for its author. */
export function compileUserPattern({ pattern }: { pattern: string }): UserPattern {
  let regex: LinearRegex;
  try {
    regex = compileLinearRegex({ pattern });
  } catch (error) {
    const reason = extractErrorMessage(error);
    return {
      problem:
        error instanceof SyntaxError ? `Invalid pattern: ${reason}` : `Pattern not allowed: ${reason}.`,
      ...(error instanceof PatternLimitError ? { tooBig: true } : {}),
    };
  }
  if (regex.hasBackreference) {
    return {
      problem: String.raw`Pattern not allowed: backreferences (\1, \k<name>) are not supported. Simplify the pattern.`,
    };
  }
  return { regex };
}

/**
 * Validate a rule pattern. Returns a user-facing problem (with the fix), or
 * undefined when the pattern is safe to run.
 */
export function checkRulePattern(pattern: string): string | undefined {
  return compileRulePattern(pattern).problem;
}

function compileRulePattern(pattern: string): UserPattern {
  return pattern.length > MAX_PATTERN_LENGTH
    ? { problem: `The pattern is longer than ${MAX_PATTERN_LENGTH} characters; shorten it.` }
    : compileUserPattern({ pattern });
}

/** Runs user patterns: compiles each once and limits what they cost together. */
export interface PatternRunner {
  /** Match a rule pattern against the first {@link MAX_PATTERN_INPUT_CHARS} of the text. */
  exec(args: { pattern: string; text: string }): { match?: PatternMatch; problem?: string };
  /**
   * Test the pattern of a rule kept from before 1.0: any pattern `RegExp`
   * accepts, on the whole text. Throws when the pattern cannot run.
   */
  testLegacy(args: { pattern: string; text: string }): boolean;
}

/**
 * One runner per piece of work (a rule set, a flow step). A rule that applies to
 * every item of a list, or a check with a hundred patterns, shares one limit.
 */
export function createPatternRunner(): PatternRunner {
  let stepsLeft = PATTERN_STEPS_PER_RUNNER;
  const compiled = new Map<string, UserPattern>();
  const compiledLegacy = new Map<string, LinearRegex>();
  const run = <T>(limit: number, work: (budget: PatternBudget) => T): T => {
    const granted = Math.min(stepsLeft, limit);
    const budget = { steps: granted };
    try {
      return work(budget);
    } finally {
      stepsLeft -= granted - Math.max(0, budget.steps);
    }
  };
  return {
    exec({ pattern, text }) {
      let entry = compiled.get(pattern);
      if (!entry) {
        entry = compileRulePattern(pattern);
        compiled.set(pattern, entry);
      }
      const { regex, problem } = entry;
      if (!regex) return { problem };
      try {
        const match = run(DEFAULT_PATTERN_STEPS, (budget) =>
          regex.exec({ text: text.slice(0, MAX_PATTERN_INPUT_CHARS), budget }),
        );
        return match ? { match } : {};
      } catch (error) {
        return { problem: extractErrorMessage(error) };
      }
    },
    testLegacy({ pattern, text }) {
      let regex = compiledLegacy.get(pattern);
      if (!regex) {
        regex = compileLinearRegex({ pattern });
        compiledLegacy.set(pattern, regex);
      }
      // The text is not cut, so an ordinary pattern on a large body may use it all.
      return run(PATTERN_STEPS_PER_RUNNER, (budget) => regex.test({ text, budget }));
    },
  };
}
