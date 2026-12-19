import { countLabel } from "@checkstack/common";
import {
  describeTarget,
  locatorKey,
  primaryLocator,
  type Target,
} from "./locator";
import { locatorHints, targetFromRecorderSelectors } from "./recorder-selectors";
import {
  asNumber,
  asRecord,
  asString,
  type ImportWarning,
  type RecorderViewport,
} from "./recorder-types";
import {
  detectSensitiveFill,
  looksLikePasswordField,
  type SensitiveReason,
} from "./secret-detection";
import { generateStepId, slugify } from "./step-ids";
import {
  containsSecretReference,
  type BrowserStep,
  type ExpectedValue,
} from "./steps";

/**
 * Chrome DevTools Recorder JSON -> browser-check steps.
 *
 * Format reference: https://developer.chrome.com/docs/devtools/recorder/reference
 *
 * The raw recording is noisy (one keyDown/keyUp/change per keystroke, scrolls,
 * incidental hovers, waits before every click). The importer cleans it up:
 *  - keyDown/keyUp/change clusters become one `fill` (+ `press` for Enter/Tab...)
 *  - scroll and `close` are dropped, incidental hover is dropped
 *  - waitForElement before an action on the same element becomes auto-wait
 *  - best locator first (aria role+name > label > testId > placeholder > text >
 *    css > xpath), every other recorded selector kept as an ordered fallback
 *  - password-like fields and token-like typed values are NOT imported: the step
 *    is marked `sensitive` with an empty value and listed in `needsSecret`
 *  - final-page assertions are suggested, never auto-added
 * Unknown or unsupported Recorder steps become warnings, never crashes.
 */

export interface NeedsSecret {
  stepId: string;
  reason: SensitiveReason;
  /** Length of the typed value that was removed (the value itself is never kept). */
  valueLength: number;
}

export interface SuggestedAssertion {
  /** Proposed step id (already unique among the imported steps). */
  id: string;
  reason: string;
  step: Extract<BrowserStep, { type: "check" }>;
}

export interface ImportStats {
  recorderSteps: number;
  importedSteps: number;
  dropped: {
    scroll: number;
    hover: number;
    keystrokes: number;
    waits: number;
    focusClicks: number;
    other: number;
  };
}

export type RecorderImportResult =
  | {
      ok: true;
      title?: string;
      viewport?: RecorderViewport;
      steps: BrowserStep[];
      warnings: ImportWarning[];
      needsSecret: NeedsSecret[];
      suggestedAssertions: SuggestedAssertion[];
      stats: ImportStats;
    }
  | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Intermediate events
// ---------------------------------------------------------------------------

type Candidate =
  | { target: Target; warnings: string[]; raw: string[] }
  | undefined;

type RecorderEvent =
  | { kind: "navigate"; index: number; url: string }
  | {
      kind: "click";
      index: number;
      double: boolean;
      button?: "left" | "right" | "middle";
      target: Target;
      raw: string[];
      timeoutMs?: number;
    }
  | {
      kind: "change";
      index: number;
      value: string;
      target: Target;
      raw: string[];
    }
  | { kind: "key"; index: number; direction: "down" | "up"; key: string }
  | { kind: "hover"; index: number; target: Target; raw: string[] }
  | {
      kind: "waitElement";
      index: number;
      target: Target;
      raw: string[];
      visible: boolean;
      detached: boolean;
      containsText?: string;
      value?: string;
      timeoutMs?: number;
    }
  | { kind: "waitExpression"; index: number; expression: string }
  | { kind: "noise"; index: number; what: "scroll" | "close" };

const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"]);
/** Keys that edit the text inside a field; noise when a `change` captures the result. */
const EDITING_KEYS = new Set([
  "Backspace",
  "Delete",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
]);

function clampTimeout(value: number | undefined): number | undefined {
  if (value === undefined) return undefined;
  const rounded = Math.round(value);
  return Math.min(300_000, Math.max(100, rounded));
}

function targetFor({
  raw,
  preferLabel,
}: {
  raw: Record<string, unknown>;
  preferLabel: boolean;
}): Candidate {
  const result = targetFromRecorderSelectors({
    selectors: raw.selectors,
    preferLabel,
  });
  return result.target
    ? {
        target: result.target,
        warnings: result.warnings,
        raw: flattenSelectors(raw.selectors),
      }
    : undefined;
}

/** Flattens Recorder selectors to comparable strings (identity of the recorded element). */
function flattenSelectors(selectors: unknown): string[] {
  if (!Array.isArray(selectors)) return [];
  return selectors.map((entry) => JSON.stringify(entry));
}

function isHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

export function importChromeRecording({
  input,
}: {
  input: string | unknown;
}): RecorderImportResult {
  let parsed: unknown = input;
  if (typeof input === "string") {
    try {
      parsed = JSON.parse(input);
    } catch {
      return { ok: false, error: "This is not valid JSON" };
    }
  }
  const root = asRecord(parsed);
  if (!root || !Array.isArray(root.steps)) {
    return {
      ok: false,
      error:
        'This does not look like a Chrome Recorder export (expected an object with a "steps" array)',
    };
  }

  const warnings: ImportWarning[] = [];
  const warn = ({
    index,
    type,
    message,
  }: {
    index?: number;
    type?: string;
    message: string;
  }) => {
    warnings.push({ recorderIndex: index, recorderType: type, message });
  };

  const rawSteps = root.steps as unknown[];
  const events: RecorderEvent[] = [];
  let viewport: RecorderViewport | undefined;
  let lastUrl: string | undefined;
  let lastTitle: string | undefined;
  const stats: ImportStats = {
    recorderSteps: rawSteps.length,
    importedSteps: 0,
    dropped: { scroll: 0, hover: 0, keystrokes: 0, waits: 0, focusClicks: 0, other: 0 },
  };

  for (const [index, entry] of rawSteps.entries()) {
    const raw = asRecord(entry);
    const type = raw ? asString(raw.type) : undefined;
    if (!raw || type === undefined) {
      warn({ index, message: "Ignored a step without a type" });
      stats.dropped.other += 1;
      continue;
    }

    // Track the last page the recording ended on (for assertion suggestions).
    if (Array.isArray(raw.assertedEvents)) {
      for (const asserted of raw.assertedEvents) {
        const event = asRecord(asserted);
        if (event && asString(event.type) === "navigation") {
          const url = asString(event.url);
          if (url !== undefined && isHttpUrl(url)) lastUrl = url;
          const title = asString(event.title);
          if (title !== undefined && title.length > 0) lastTitle = title;
        }
      }
    }
    if (Array.isArray(raw.frame) && raw.frame.length > 0) {
      warn({
        index,
        type,
        message:
          "This step targets an element inside an iframe; iframes are not supported, so the step may not find its element",
      });
    }

    const timeoutMs = clampTimeout(asNumber(raw.timeout));

    switch (type) {
      case "setViewport": {
        const width = asNumber(raw.width);
        const height = asNumber(raw.height);
        if (width !== undefined && height !== undefined) {
          viewport = {
            width,
            height,
            ...(raw.isMobile === true ? { isMobile: true } : {}),
          };
        }
        break;
      }
      case "navigate": {
        const url = asString(raw.url);
        if (url === undefined || !isHttpUrl(url)) {
          warn({
            index,
            type,
            message: `Skipped navigation to ${url ?? "an unknown address"}: only http(s) pages are supported`,
          });
          stats.dropped.other += 1;
        } else {
          lastUrl = url;
          events.push({ kind: "navigate", index, url });
        }
        break;
      }
      case "click":
      case "doubleClick": {
        const candidate = targetFor({ raw, preferLabel: false });
        if (!candidate) {
          warn({
            index,
            type,
            message: "Skipped a click without usable selectors",
          });
          stats.dropped.other += 1;
          break;
        }
        for (const message of candidate.warnings) {
          warn({ index, type, message });
        }
        const button =
          raw.button === "secondary"
            ? "right"
            : raw.button === "auxiliary"
              ? "middle"
              : undefined;
        events.push({
          kind: "click",
          index,
          double: type === "doubleClick",
          button,
          target: candidate.target,
          raw: candidate.raw,
          timeoutMs,
        });
        break;
      }
      case "change": {
        const candidate = targetFor({ raw, preferLabel: true });
        const value = asString(raw.value);
        if (!candidate || value === undefined) {
          warn({
            index,
            type,
            message: "Skipped a value change without selectors or a value",
          });
          stats.dropped.other += 1;
          break;
        }
        for (const message of candidate.warnings) {
          warn({ index, type, message });
        }
        events.push({
          kind: "change",
          index,
          value,
          target: candidate.target,
          raw: candidate.raw,
        });
        break;
      }
      case "keyDown":
      case "keyUp": {
        const key = asString(raw.key);
        if (key === undefined) {
          stats.dropped.other += 1;
          break;
        }
        events.push({
          kind: "key",
          index,
          direction: type === "keyDown" ? "down" : "up",
          key,
        });
        break;
      }
      case "hover": {
        const candidate = targetFor({ raw, preferLabel: false });
        if (!candidate) {
          stats.dropped.hover += 1;
          break;
        }
        events.push({
          kind: "hover",
          index,
          target: candidate.target,
          raw: candidate.raw,
        });
        break;
      }
      case "scroll": {
        stats.dropped.scroll += 1;
        events.push({ kind: "noise", index, what: "scroll" });
        break;
      }
      case "close": {
        events.push({ kind: "noise", index, what: "close" });
        break;
      }
      case "waitForElement": {
        const candidate = targetFor({ raw, preferLabel: false });
        if (!candidate) {
          warn({
            index,
            type,
            message: "Skipped a wait without usable selectors",
          });
          stats.dropped.other += 1;
          break;
        }
        for (const message of candidate.warnings) {
          warn({ index, type, message });
        }
        const operator = asString(raw.operator);
        const count = asNumber(raw.count) ?? 1;
        const detached =
          (operator === "==" || operator === "<=") && count === 0;
        if (!detached && count > 1) {
          warn({
            index,
            type,
            message: `Waiting for ${countLabel({ count, singular: "match", plural: "matches" })} is not supported; waiting for the element instead`,
          });
        }
        const properties = asRecord(raw.properties) ?? {};
        const attributes = asRecord(raw.attributes) ?? {};
        const containsText = asString(properties["innerText"]);
        const value = asString(properties.value);
        const otherProperties = Object.keys(properties).filter(
          (key) => key !== "innerText" && key !== "value",
        );
        if (otherProperties.length > 0 || Object.keys(attributes).length > 0) {
          warn({
            index,
            type,
            message: `Ignored element ${[...otherProperties, ...Object.keys(attributes)].join(", ")} conditions of this wait; add a Check step if they matter`,
          });
        }
        events.push({
          kind: "waitElement",
          index,
          target: candidate.target,
          raw: candidate.raw,
          visible: raw.visible !== false,
          detached,
          containsText,
          value,
          timeoutMs,
        });
        break;
      }
      case "waitForExpression": {
        const expression = asString(raw.expression);
        if (expression === undefined) {
          stats.dropped.other += 1;
          break;
        }
        events.push({ kind: "waitExpression", index, expression });
        break;
      }
      default: {
        warn({
          index,
          type,
          message: `Unsupported Recorder step type "${type}" was skipped`,
        });
        stats.dropped.other += 1;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Pass 2: clean up and build steps
  // -------------------------------------------------------------------------

  const taken = new Set<string>();
  const steps: BrowserStep[] = [];
  const needsSecret: NeedsSecret[] = [];
  let lastWaitTarget: Target | undefined;



  const baseName = ({ target }: { target: Target }): string => {
    const locator = primaryLocator({ target });
    const hint =
      locator.name ??
      locator.label ??
      locator.text ??
      locator.testId ??
      locator.placeholder ??
      locator.role ??
      locator.css ??
      locator.xpath ??
      "element";
    return slugify({ text: hint }).slice(0, 28) || "element";
  };

  const push = ({ step }: { step: BrowserStep }) => {
    steps.push(step);
  };

  const withCommon = ({ timeoutMs }: { timeoutMs?: number }) =>
    timeoutMs === undefined ? {} : { timeoutMs };

  let cursor = 0;
  while (cursor < events.length) {
    const event = events[cursor];

    if (event.kind === "key" || event.kind === "change") {
      // Cluster: maximal run of key/change events.
      let end = cursor;
      while (
        end < events.length &&
        (events[end].kind === "key" || events[end].kind === "change")
      ) {
        end += 1;
      }
      const run = events.slice(cursor, end);
      cursor = end;

      const changes = new Map<
        string,
        Extract<RecorderEvent, { kind: "change" }>
      >();
      for (const item of run) {
        if (item.kind === "change") {
          const key = locatorKey({
            locator: primaryLocator({ target: item.target }),
          });
          changes.delete(key); // last occurrence wins, positioned last
          changes.set(key, item);
        }
      }
      const downs = run.filter(
        (item): item is Extract<RecorderEvent, { kind: "key" }> =>
          item.kind === "key" && item.direction === "down",
      );
      const hasChange = changes.size > 0;

      for (const change of changes.values()) {
        const hints = [
          ...locatorHints({ locator: primaryLocator({ target: change.target }) }),
          ...(change.target.fallbacks ?? []).flatMap((locator) =>
            locatorHints({ locator }),
          ),
        ];
        const reason = detectSensitiveFill({ value: change.value, hints });
        const boundPassword =
          reason === undefined &&
          containsSecretReference({ value: change.value }) &&
          looksLikePasswordField({ hints });
        const id = generateStepId({
          base: `fill_${baseName({ target: change.target })}`,
          taken,
        });
        const role = primaryLocator({ target: change.target }).role;
        if (role === "combobox" || role === "listbox") {
          warn({
            index: change.index,
            type: "change",
            message: `"${id}" fills a ${role}. If this is a native <select> element, change the step to "Select option"`,
          });
        }
        if (reason) {
          needsSecret.push({
            stepId: id,
            reason,
            valueLength: change.value.length,
          });
          push({
            step: {
              id,
              type: "fill",
              target: change.target,
              value: "",
              sensitive: true,
            },
          });
        } else {
          push({
            step: {
              id,
              type: "fill",
              target: change.target,
              value: change.value,
              ...(boundPassword ? { sensitive: true } : {}),
            },
          });
        }
      }

      const pressKeys: string[] = [];
      for (const down of downs) {
        if (MODIFIER_KEYS.has(down.key)) continue;
        const printable = down.key.length === 1;
        if (hasChange && (printable || EDITING_KEYS.has(down.key))) continue;
        pressKeys.push(down.key);
      }
      for (const key of pressKeys) {
        const id = generateStepId({ base: `press_${key}`, taken });
        push({ step: { id, type: "press", key } });
      }
      stats.dropped.keystrokes += downs.length - pressKeys.length;
      continue;
    }

    const next = events[cursor + 1];
    cursor += 1;

    switch (event.kind) {
      case "navigate": {
        const previous = steps.at(-1);
        if (previous?.type === "goto" && previous.url === event.url) break;
        let host = "page";
        try {
          const url = new URL(event.url);
          host = `${url.hostname}${url.pathname === "/" ? "" : url.pathname}`;
        } catch {
          // keep default
        }
        const id = generateStepId({
          base: `goto_${slugify({ text: host }).slice(0, 30)}`,
          taken,
        });
        push({ step: { id, type: "goto", url: event.url } });
        break;
      }
      case "click": {
        // A click that only focuses a field before typing into it is redundant.
        let ahead = cursor;
        while (events[ahead]?.kind === "key") ahead += 1;
        const typed = events[ahead];
        if (
          !event.double &&
          typed?.kind === "change" &&
          sameElement({ a: event, b: typed })
        ) {
          stats.dropped.focusClicks += 1;
          break;
        }
        const id = generateStepId({
          base: `${event.double ? "dblclick" : "click"}_${baseName({ target: event.target })}`,
          taken,
        });
        if (event.double) {
          push({
            step: {
              id,
              type: "dblclick",
              target: event.target,
              ...withCommon({ timeoutMs: event.timeoutMs }),
            },
          });
        } else {
          push({
            step: {
              id,
              type: "click",
              target: event.target,
              ...(event.button ? { button: event.button } : {}),
              ...withCommon({ timeoutMs: event.timeoutMs }),
            },
          });
        }
        break;
      }
      case "hover": {
        const incidental =
          next === undefined ||
          next.kind === "hover" ||
          ((next.kind === "click" || next.kind === "change") &&
            sameElement({ a: event, b: next }));
        if (incidental) {
          stats.dropped.hover += 1;
          break;
        }
        const id = generateStepId({
          base: `hover_${baseName({ target: event.target })}`,
          taken,
        });
        push({ step: { id, type: "hover", target: event.target } });
        break;
      }
      case "waitElement": {
        lastWaitTarget = event.target;
        const following = events.slice(cursor).find((e) => e.kind !== "noise");
        const autoWaits =
          event.visible &&
          !event.detached &&
          event.containsText === undefined &&
          event.value === undefined &&
          following !== undefined &&
          (following.kind === "click" ||
            following.kind === "change" ||
            following.kind === "hover") &&
          sameElement({ a: event, b: following });
        if (autoWaits) {
          stats.dropped.waits += 1;
          break;
        }
        if (event.containsText !== undefined || event.value !== undefined) {
          const useValue = event.containsText === undefined;
          const id = generateStepId({
            base: `check_${baseName({ target: event.target })}`,
            taken,
          });
          push({
            step: {
              id,
              type: "check",
              target: event.target,
              matcher: useValue ? "toHaveValue" : "toContainText",
              expected: (useValue ? event.value : event.containsText) as string,
              ...withCommon({ timeoutMs: event.timeoutMs }),
            },
          });
          break;
        }
        const id = generateStepId({
          base: `wait_${baseName({ target: event.target })}`,
          taken,
        });
        push({
          step: {
            id,
            type: "waitFor",
            target: event.target,
            state: event.detached
              ? "detached"
              : event.visible
                ? "visible"
                : "attached",
            ...withCommon({ timeoutMs: event.timeoutMs }),
          },
        });
        break;
      }
      case "waitExpression": {
        const id = generateStepId({ base: "wait_for_condition", taken });
        warn({
          index: event.index,
          type: "waitForExpression",
          message: `Converted a custom wait condition into the script step "${id}"; review it`,
        });
        push({
          step: {
            id,
            type: "script",
            code: `await page.waitForFunction(${JSON.stringify(event.expression)});`,
          },
        });
        break;
      }
      case "noise": {
        break;
      }
    }
  }

  // Suggested final-page assertions.
  const suggestedAssertions: SuggestedAssertion[] = [];
  const suggest = ({
    base,
    reason,
    check,
  }: {
    base: string;
    reason: string;
    check: Omit<Extract<BrowserStep, { type: "check" }>, "id">;
  }) => {
    const id = generateStepId({ base, taken });
    suggestedAssertions.push({ id, reason, step: { id, ...check } });
  };
  if (lastUrl !== undefined) {
    let expected: ExpectedValue = lastUrl;
    try {
      const url = new URL(lastUrl);
      if (url.pathname !== "/") {
        expected = { regex: escapeRegex({ text: url.pathname }) };
      }
    } catch {
      // keep full url
    }
    suggest({
      base: "check_url",
      reason: "The recording ended on this page",
      check: { type: "check", matcher: "toHaveURL", expected },
    });
  }
  if (lastTitle !== undefined) {
    suggest({
      base: "check_title",
      reason: "The page title when the recording ended",
      check: {
        type: "check",
        matcher: "toHaveTitle",
        expected: { regex: escapeRegex({ text: lastTitle }) },
      },
    });
  }
  if (lastWaitTarget !== undefined) {
    suggest({
      base: "check_visible",
      reason: `You waited for ${describeTarget({ target: lastWaitTarget })} in the recording`,
      check: { type: "check", target: lastWaitTarget, matcher: "toBeVisible" },
    });
  }

  stats.importedSteps = steps.length;
  return {
    ok: true,
    title: asString(root.title),
    viewport,
    steps,
    warnings,
    needsSecret,
    suggestedAssertions,
    stats,
  };
}

function sameElement({
  a,
  b,
}: {
  a: { raw: string[] };
  b: { raw: string[] };
}): boolean {
  return a.raw.some((selector) => b.raw.includes(selector));
}

function escapeRegex({ text }: { text: string }): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`);
}
