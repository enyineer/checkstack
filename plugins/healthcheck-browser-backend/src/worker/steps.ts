import type { BrowserContext, Locator as PwLocator, Page } from "playwright-core";
import type { LoadedPlaywright } from "./playwright";
import { disallowedHostMessage, type NavigationGuard } from "./allowed-hosts";
import type { StepResult, FailureClass, Box, SuggestedLocator } from "../protocol";
import { MAX_VARIABLE_CHARS, isTimeoutError, messageOf } from "./constants";
import {
  MissingSecretError,
  interpolateStep,
  maskSecretValues,
  referencesSecret,
  type InterpolationScope,
} from "./interpolate";
import {
  parseAriaSnapshot,
  resolveTarget,
  suggestAlternatives,
  toPlaywrightLocator,
  type TargetSpec,
} from "./locators";
import { withTimeout } from "./timeout";
import { assessRegex, boundPatternInput, testPattern } from "./regex-guard";

/**
 * Runs the steps of a browser check against a Playwright page.
 *
 * Every step type maps to a Playwright call that auto-waits for its element,
 * and every `check` is a web-first assertion that retries until it passes or
 * times out. A step either passes or reports a failure CLASS; the class decides
 * whether the failure is an assertable metric (a missing element, a failed
 * check, a throwing script) or a transport failure (the page could not even be
 * loaded, the browser died).
 */

/** The step shape the runner needs. The host validated it against the real schema. */
export interface RunnableStep {
  id: string;
  type: string;
  name?: string;
  timeoutMs?: number;
  retries?: number;
  target?: TargetSpec;
  url?: string;
  waitUntil?: "load" | "domcontentloaded" | "commit";
  button?: "left" | "right" | "middle";
  value?: string;
  sensitive?: boolean;
  by?: "value" | "label" | "index";
  checked?: boolean;
  key?: string;
  state?: "visible" | "hidden" | "attached" | "detached";
  matcher?: string;
  expected?: string | number | { regex: string; flags?: string };
  not?: boolean;
  from?: "text" | "value" | "attribute" | "count" | "url" | "title";
  attribute?: string;
  variable?: string;
  fullPage?: boolean;
  code?: string;
}

export interface StepOutcome {
  ok: boolean;
  failureClass?: FailureClass;
  message?: string;
  /** The failure means the probe could not complete (not an assertable result). */
  transport?: boolean;
  matchCount?: number;
  box?: Box;
  locatorUsed?: number;
  suggestions?: SuggestedLocator[];
  variables?: Record<string, string>;
  console?: string[];
  /** A screenshot the step asked for (kept whatever the screenshot mode). */
  requestedScreenshot?: boolean;
}

export interface RunState {
  /** Playwright's web-first `expect` (loaded by the worker). */
  expect: LoadedPlaywright["expect"];
  context: BrowserContext;
  /** The page steps act on (follows a popup the flow opened). */
  currentPage: () => Page;
  scope: InterpolationScope;
  /** Every secret value delivered to the run (masked out of all text). */
  secretValues: string[];
  /** Targets of steps that typed a secret, masked in every later screenshot. */
  maskTargets: TargetSpec[];
  defaultTimeoutMs: number;
  /** Milliseconds left in the run budget. */
  remainingMs: () => number;
  counters: { fallbacksUsed: number };
  setLastStatus: (status: number) => void;
  /** Keeps the browser on the allowed hosts of the check. */
  navigation: Pick<NavigationGuard, "admit" | "blockedHost">;
  /** The element box of the last resolved target, for the screenshot frame. */
  maxScreenshotBytes: number;
}

const MAX_MESSAGE_CHARS = 500;

/** Whether a check holds when nothing matches its target: "is hidden", "appears 0 times". */
export function passesWithoutElement({
  matcher,
  negate,
  expected,
}: {
  matcher: string;
  negate: boolean;
  expected: RunnableStep["expected"];
}): boolean {
  switch (matcher) {
    case "toBeHidden": {
      return !negate;
    }
    case "toBeVisible": {
      return negate;
    }
    case "toHaveCount": {
      return (Number(expected) === 0) !== negate;
    }
    default: {
      return false;
    }
  }
}

class StepFailure extends Error {
  constructor(
    readonly failureClass: FailureClass,
    message: string,
    readonly extra: Partial<StepOutcome> = {},
  ) {
    super(message);
    this.name = "StepFailure";
  }
}

function clip({ text, max = MAX_MESSAGE_CHARS }: { text: string; max?: number }): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** The first meaningful line(s) of a Playwright error, without its call log. */
function summarizeError({ error }: { error: unknown }): string {
  const text = messageOf(error);
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^Call log:?$/i.test(line));
  const logIndex = text.indexOf("Call log:");
  const head = (logIndex === -1 ? lines : text.slice(0, logIndex).split("\n").map((l) => l.trim()).filter(Boolean)).slice(0, 4);
  return head.join(" ");
}

function isTimeout({ error }: { error: unknown }): boolean {
  return isTimeoutError(error);
}

function isClosed({ error }: { error: unknown }): boolean {
  const message = messageOf(error);
  return /Target (page|closed)|browser has been closed|Browser closed|context or browser has been closed|Target crashed|Page crashed/i.test(
    message,
  );
}

function toExpected({
  expected,
}: {
  expected: string | number | { regex: string; flags?: string } | undefined;
}): string | RegExp {
  if (expected !== null && typeof expected === "object") {
    const verdict = assessRegex({ source: expected.regex, flags: expected.flags });
    if (!verdict.safe) {
      throw new StepFailure(
        "transport",
        `Configuration: the pattern /${expected.regex}/ was refused. ${verdict.reason}`,
        { transport: true },
      );
    }
    return new RegExp(expected.regex, expected.flags);
  }
  return String(expected ?? "");
}

async function boxOf({ locator }: { locator: PwLocator }): Promise<Box | undefined> {
  try {
    const box = await locator.first().boundingBox({ timeout: 500 });
    return box ?? undefined;
  } catch {
    return undefined;
  }
}

async function suggestionsFor({
  page,
  target,
}: {
  page: Page;
  target: TargetSpec;
}): Promise<SuggestedLocator[]> {
  const snapshot = await withTimeout({
    run: () => page.locator("body").ariaSnapshot({ timeout: 2000 }),
    ms: 2500,
    fallback: "",
  });
  return suggestAlternatives({ nodes: parseAriaSnapshot({ snapshot }), target });
}

async function resolveOrFail({
  state,
  target,
  timeoutMs,
}: {
  state: RunState;
  target: TargetSpec;
  timeoutMs: number;
}): Promise<{ locator: PwLocator; usedIndex: number; matchCount: number }> {
  const page = state.currentPage();
  const resolved = await resolveTarget({ page, target, timeoutMs });
  if (!resolved) {
    throw new StepFailure(
      "locator_not_found",
      "No element matched the target (including its fallbacks).",
      {
        matchCount: 0,
        suggestions: await suggestionsFor({ page, target }),
      },
    );
  }
  if (resolved.usedIndex > 0) state.counters.fallbacksUsed += 1;
  return resolved;
}

/** The Playwright `AsyncFunction` constructor (the script step compiles with it). */
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (
  ...args: string[]
) => (...args: unknown[]) => Promise<unknown>;

async function runScript({
  state,
  step,
  timeoutMs,
}: {
  state: RunState;
  step: RunnableStep;
  timeoutMs: number;
}): Promise<StepOutcome> {
  const lines: string[] = [];
  const write = (...parts: unknown[]) => {
    if (lines.length >= 100) return;
    lines.push(
      clip({
        text: maskSecretValues({
          text: parts.map((part) => (typeof part === "string" ? part : JSON.stringify(part))).join(" "),
          values: state.secretValues,
        }),
        max: 500,
      }),
    );
  };
  const scriptConsole = {
    log: write,
    info: write,
    warn: write,
    error: write,
    debug: write,
  };
  let fn: (...args: unknown[]) => Promise<unknown>;
  try {
    fn = new AsyncFunction("page", "expect", "vars", "secrets", "console", step.code ?? "");
  } catch (error) {
    throw new StepFailure(
      "script_error",
      `The script does not compile: ${summarizeError({ error })}`,
      { console: lines },
    );
  }
  const vars = structuredClone(state.scope.variables) as Record<string, unknown>;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const returned = await Promise.race([
      fn(state.currentPage(), state.expect, vars, { ...state.scope.secrets }, scriptConsole),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new StepFailure(
                "script_error",
                `The script did not finish within ${timeoutMs} ms.`,
              ),
            ),
          timeoutMs,
        );
      }),
    ]);
    const outcome: StepOutcome = { ok: true, console: lines };
    if (returned !== undefined) {
      const text = typeof returned === "string" ? returned : JSON.stringify(returned);
      outcome.variables = {
        result: clip({
          text: maskSecretValues({ text: text ?? "", values: state.secretValues }),
          max: MAX_VARIABLE_CHARS,
        }),
      };
    }
    return outcome;
  } catch (error) {
    if (error instanceof StepFailure) {
      error.extra.console = lines;
      throw error;
    }
    if (isClosed({ error })) throw error;
    throw new StepFailure("script_error", `The script failed: ${summarizeError({ error })}`, {
      console: lines,
    });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function runCheck({
  state,
  step,
  timeoutMs,
}: {
  state: RunState;
  step: RunnableStep;
  timeoutMs: number;
}): Promise<StepOutcome> {
  const matcher = step.matcher ?? "";
  const page = state.currentPage();
  const negate = step.not === true;

  // Page matchers: strings use Playwright's own retrying matcher; patterns are
  // polled here so the guarded matcher (bounded input) evaluates them.
  if (matcher === "toHaveURL" || matcher === "toHaveTitle") {
    const read = matcher === "toHaveURL"
      ? async () => page.url()
      : () => withTimeout({ run: () => page.title(), ms: 1500, fallback: "" });
    const expected = toExpected({ expected: step.expected });
    if (typeof expected === "string") {
      const assertion = negate ? state.expect(page).not : state.expect(page);
      try {
        await (matcher === "toHaveURL"
          ? assertion.toHaveURL(expected, { timeout: timeoutMs })
          : assertion.toHaveTitle(expected, { timeout: timeoutMs }));
      } catch (error) {
        throw new StepFailure("assertion", summarizeError({ error }));
      }
      return { ok: true };
    }
    const deadline = performance.now() + timeoutMs;
    let last = "";
    for (;;) {
      last = await read();
      const matches = testPattern({
        source: expected.source,
        flags: expected.flags,
        text: last,
      });
      if (matches !== negate) return { ok: true };
      if (performance.now() >= deadline) {
        throw new StepFailure(
          "assertion",
          `Expected the ${matcher === "toHaveURL" ? "URL" : "title"} ${negate ? "not " : ""}to match ${expected}, received "${clip({ text: boundPatternInput({ text: last }), max: 200 })}".`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }

  if (step.target === undefined) {
    throw new StepFailure("transport", `Configuration: ${matcher} needs an element target.`, {
      transport: true,
    });
  }
  // A missing element is a valid state for these (it is hidden / absent), so the
  // target is only resolved leniently.
  const absenceIsFine = passesWithoutElement({ matcher, negate, expected: step.expected });
  const resolved = await resolveTarget({
    page,
    target: step.target,
    timeoutMs: absenceIsFine ? Math.min(timeoutMs, 500) : timeoutMs,
  });
  if (!resolved && !absenceIsFine) {
    throw new StepFailure(
      "locator_not_found",
      "No element matched the target (including its fallbacks).",
      { matchCount: 0, suggestions: await suggestionsFor({ page, target: step.target }) },
    );
  }
  if (resolved && resolved.usedIndex > 0) state.counters.fallbacksUsed += 1;
  const locator =
    resolved?.locator ?? toPlaywrightLocator({ page, spec: step.target });
  const options = { timeout: timeoutMs };
  const assertion = negate ? state.expect(locator).not : state.expect(locator);
  try {
    switch (matcher) {
      case "toBeVisible": {
        await assertion.toBeVisible(options);
        break;
      }
      case "toBeHidden": {
        await assertion.toBeHidden(options);
        break;
      }
      case "toBeEnabled": {
        await assertion.toBeEnabled(options);
        break;
      }
      case "toBeDisabled": {
        await assertion.toBeDisabled(options);
        break;
      }
      case "toBeChecked": {
        await assertion.toBeChecked(options);
        break;
      }
      case "toHaveText": {
        await assertion.toHaveText(toExpected({ expected: step.expected }), options);
        break;
      }
      case "toContainText": {
        await assertion.toContainText(toExpected({ expected: step.expected }), options);
        break;
      }
      case "toHaveValue": {
        await assertion.toHaveValue(toExpected({ expected: step.expected }), options);
        break;
      }
      case "toHaveCount": {
        await assertion.toHaveCount(Number(step.expected), options);
        break;
      }
      default: {
        throw new StepFailure("transport", `Configuration: unknown matcher ${matcher}.`, {
          transport: true,
        });
      }
    }
  } catch (error) {
    if (error instanceof StepFailure) throw error;
    if (isClosed({ error })) throw error;
    const count = await locator.count().catch(() => 0);
    throw new StepFailure(count === 0 && !absenceIsFine ? "locator_not_found" : "assertion", summarizeError({ error }), {
      matchCount: count,
      ...(count === 0 && !absenceIsFine
        ? { suggestions: await suggestionsFor({ page, target: step.target }) }
        : {}),
    });
  }
  const outcome: StepOutcome = { ok: true, matchCount: resolved?.matchCount ?? 0 };
  if (resolved) {
    outcome.locatorUsed = resolved.usedIndex;
    const box = await boxOf({ locator: resolved.locator });
    if (box) outcome.box = box;
  }
  return outcome;
}

/**
 * The flow left the allowed hosts: no further step may run, since it could type
 * a secret into a page the check was never meant to use.
 */
function leftAllowedHosts({ state }: { state: RunState }): StepFailure | undefined {
  const host = state.navigation.blockedHost();
  return host === undefined
    ? undefined
    : new StepFailure("transport", `Configuration: ${disallowedHostMessage({ host })}`, {
        transport: true,
      });
}

/** Run one step ONCE. Throws {@link StepFailure} (or a Playwright error). */
async function runStepOnce({
  state,
  raw,
  timeoutMs,
}: {
  state: RunState;
  raw: RunnableStep;
  timeoutMs: number;
}): Promise<StepOutcome> {
  const step = interpolateStep({ step: raw, scope: state.scope });
  const page = state.currentPage();
  const withTarget = async (
    act: (found: { locator: PwLocator }) => Promise<void>,
  ): Promise<StepOutcome> => {
    if (step.target === undefined) {
      throw new StepFailure("transport", `Configuration: ${step.type} needs a target.`, {
        transport: true,
      });
    }
    const found = await resolveOrFail({ state, target: step.target, timeoutMs });
    const before = await boxOf({ locator: found.locator });
    try {
      await act({ locator: found.locator });
    } catch (error) {
      if (isClosed({ error })) throw error;
      const ambiguous = /strict mode violation/i.test(String(error));
      throw new StepFailure(
        "locator_not_found",
        ambiguous
          ? `The target matches ${found.matchCount} elements; narrow it down (add a name, or pick the nth match).`
          : summarizeError({ error }),
        { matchCount: found.matchCount, locatorUsed: found.usedIndex },
      );
    }
    const after = await boxOf({ locator: found.locator });
    const box = after ?? before;
    return {
      ok: true,
      matchCount: found.matchCount,
      locatorUsed: found.usedIndex,
      ...(box ? { box } : {}),
    };
  };

  switch (step.type) {
    case "goto": {
      const url = step.url ?? "";
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        throw new StepFailure("transport", `Configuration: "${clip({ text: url, max: 100 })}" is not a valid URL.`, {
          transport: true,
        });
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new StepFailure(
          "transport",
          `Configuration: only http and https pages can be opened, not ${parsed.protocol}`,
          { transport: true },
        );
      }
      if (!state.navigation.admit({ url })) return { ok: false };
      try {
        const response = await page.goto(url, {
          waitUntil: step.waitUntil ?? "load",
          timeout: timeoutMs,
        });
        if (response) state.setLastStatus(response.status());
      } catch (error) {
        if (isClosed({ error })) throw error;
        const message = summarizeError({ error });
        if (isTimeout({ error }) || /ERR_TIMED_OUT/.test(message)) {
          throw new StepFailure(
            "navigation_timeout",
            `The page did not load within ${timeoutMs} ms.`,
            { transport: true },
          );
        }
        throw new StepFailure("transport", message, { transport: true });
      }
      return { ok: true };
    }
    case "click": {
      return withTarget(({ locator }) =>
        locator.click({ timeout: timeoutMs, button: step.button ?? "left" }),
      );
    }
    case "dblclick": {
      return withTarget(({ locator }) => locator.dblclick({ timeout: timeoutMs }));
    }
    case "hover": {
      return withTarget(({ locator }) => locator.hover({ timeout: timeoutMs }));
    }
    case "fill": {
      const outcome = await withTarget(({ locator }) =>
        locator.fill(step.value ?? "", { timeout: timeoutMs }),
      );
      if (
        step.target !== undefined &&
        (step.sensitive === true ||
          (raw.value !== undefined && referencesSecret({ text: raw.value })))
      ) {
        state.maskTargets.push(step.target);
      }
      return outcome;
    }
    case "select": {
      return withTarget(async ({ locator }) => {
        const value = step.value ?? "";
        const by = step.by ?? "value";
        const choice =
          by === "label" ? { label: value } : by === "index" ? { index: Number(value) } : { value };
        await locator.selectOption(choice, { timeout: timeoutMs });
      });
    }
    case "setChecked": {
      return withTarget(({ locator }) =>
        locator.setChecked(step.checked === true, { timeout: timeoutMs }),
      );
    }
    case "press": {
      if (step.target === undefined) {
        await page.keyboard.press(step.key ?? "");
        return { ok: true };
      }
      return withTarget(({ locator }) => locator.press(step.key ?? "", { timeout: timeoutMs }));
    }
    case "waitFor": {
      if (step.target === undefined || step.state === undefined) {
        throw new StepFailure("transport", "Configuration: waitFor needs a target and a state.", {
          transport: true,
        });
      }
      const gone = step.state === "hidden" || step.state === "detached";
      const resolved = await resolveTarget({
        page,
        target: step.target,
        timeoutMs: gone ? Math.min(timeoutMs, 500) : timeoutMs,
      });
      if (!resolved && !gone) {
        throw new StepFailure("locator_not_found", "No element matched the target.", {
          matchCount: 0,
          suggestions: await suggestionsFor({ page, target: step.target }),
        });
      }
      if (resolved && resolved.usedIndex > 0) state.counters.fallbacksUsed += 1;
      const locator = resolved?.locator ?? toPlaywrightLocator({ page, spec: step.target });
      try {
        await locator.first().waitFor({ state: step.state, timeout: timeoutMs });
      } catch (error) {
        if (isClosed({ error })) throw error;
        throw new StepFailure("locator_not_found", summarizeError({ error }), {
          matchCount: resolved?.matchCount ?? 0,
        });
      }
      return { ok: true, matchCount: resolved?.matchCount ?? 0 };
    }
    case "check": {
      return runCheck({ state, step, timeoutMs });
    }
    case "extract": {
      const variable = step.variable ?? "value";
      const store = (text: string): StepOutcome => ({
        ok: true,
        variables: {
          [variable]: clip({
            text: maskSecretValues({ text: text.trim(), values: state.secretValues }),
            max: MAX_VARIABLE_CHARS,
          }),
        },
      });
      if (step.from === "url") return store(page.url());
      if (step.from === "title") {
        return store(await withTimeout({ run: () => page.title(), ms: timeoutMs, fallback: "" }));
      }
      if (step.target === undefined) {
        throw new StepFailure("transport", "Configuration: extract needs a target.", {
          transport: true,
        });
      }
      const found = await resolveOrFail({ state, target: step.target, timeoutMs });
      try {
        let text: string;
        switch (step.from) {
          case "count": {
            text = String(await found.locator.count());
            break;
          }
          case "value": {
            text = await found.locator.first().inputValue({ timeout: timeoutMs });
            break;
          }
          case "attribute": {
            text =
              (await found.locator
                .first()
                .getAttribute(step.attribute ?? "", { timeout: timeoutMs })) ?? "";
            break;
          }
          default: {
            text = (await found.locator.first().textContent({ timeout: timeoutMs })) ?? "";
          }
        }
        const outcome = store(text);
        outcome.matchCount = found.matchCount;
        outcome.locatorUsed = found.usedIndex;
        return outcome;
      } catch (error) {
        if (isClosed({ error })) throw error;
        throw new StepFailure("locator_not_found", summarizeError({ error }), {
          matchCount: found.matchCount,
        });
      }
    }
    case "screenshot": {
      return { ok: true, requestedScreenshot: true };
    }
    case "script": {
      return runScript({ state, step: raw, timeoutMs });
    }
    default: {
      throw new StepFailure("transport", `Configuration: unknown step type "${step.type}".`, {
        transport: true,
      });
    }
  }
}

export interface StepRunResult {
  result: StepResult;
  outcome: StepOutcome;
}

/**
 * Run one step with its retries. A retry repeats only the failing step (the
 * page keeps its state); the check-level retry that restarts the whole flow in
 * a fresh browser is the host's job.
 */
export async function runStep({
  state,
  step,
}: {
  state: RunState;
  step: RunnableStep;
}): Promise<StepRunResult> {
  const started = performance.now();
  const attemptsAllowed = 1 + Math.max(0, Math.min(3, step.retries ?? 0));
  let attempts = 0;
  let outcome: StepOutcome = { ok: false };
  for (;;) {
    attempts += 1;
    const timeoutMs = Math.max(
      100,
      Math.min(step.timeoutMs ?? state.defaultTimeoutMs, state.remainingMs()),
    );
    if (state.remainingMs() <= 0) {
      outcome = {
        ok: false,
        failureClass: "transport",
        transport: true,
        message: "The check ran out of time before this step could run.",
      };
      break;
    }
    try {
      const left = leftAllowedHosts({ state });
      if (left) throw left;
      outcome = await runStepOnce({ state, raw: step, timeoutMs });
    } catch (error) {
      outcome = failureOutcome({ error, state });
    }
    // The step itself may have been what led away, whatever it reports.
    const left = leftAllowedHosts({ state });
    if (left) outcome = failureOutcome({ error: left, state });
    if (outcome.ok || outcome.transport === true || attempts >= attemptsAllowed) break;
    if (state.remainingMs() <= 0) break;
  }
  const result: StepResult = {
    id: step.id,
    type: step.type,
    status: outcome.ok ? "passed" : "failed",
    durationMs: Math.round(performance.now() - started),
    attempts,
    ...(outcome.failureClass ? { failureClass: outcome.failureClass } : {}),
    ...(outcome.message
      ? {
          message: clip({
            text: maskSecretValues({ text: outcome.message, values: state.secretValues }),
          }),
        }
      : {}),
    ...(outcome.matchCount === undefined ? {} : { matchCount: outcome.matchCount }),
    ...(outcome.box ? { box: outcome.box } : {}),
    ...(outcome.locatorUsed === undefined ? {} : { locatorUsed: outcome.locatorUsed }),
    ...(outcome.suggestions && outcome.suggestions.length > 0
      ? { suggestions: outcome.suggestions.slice(0, 3) }
      : {}),
    ...(outcome.variables ? { variables: outcome.variables } : {}),
    ...(outcome.console && outcome.console.length > 0 ? { console: outcome.console } : {}),
  };
  return { result, outcome };
}

function failureOutcome({
  error,
  state,
}: {
  error: unknown;
  state: RunState;
}): StepOutcome {
  const mask = (text: string) => maskSecretValues({ text, values: state.secretValues });
  if (error instanceof StepFailure) {
    return {
      ok: false,
      failureClass: error.failureClass,
      message: mask(error.message),
      ...error.extra,
      ...(error.failureClass === "transport" || error.extra.transport === true
        ? { transport: true }
        : {}),
    };
  }
  if (error instanceof MissingSecretError) {
    return {
      ok: false,
      failureClass: "transport",
      transport: true,
      message: `Configuration: ${error.message}`,
    };
  }
  if (isClosed({ error })) {
    return {
      ok: false,
      failureClass: "transport",
      transport: true,
      message: "The browser closed or crashed during the step.",
    };
  }
  return {
    ok: false,
    failureClass: "transport",
    transport: true,
    message: mask(summarizeError({ error })),
  };
}

