import { primaryLocator, type Locator, type Target } from "./locator";
import { recorderSelectorForLocator } from "./recorder-selectors";
import type { ImportWarning, RecorderViewport } from "./recorder-types";
import type { BrowserStep } from "./steps";

/**
 * Browser-check steps -> Chrome DevTools Recorder JSON, so a check can be
 * opened, replayed and re-recorded in Chrome again.
 * Format reference: https://developer.chrome.com/docs/devtools/recorder/reference
 *
 * Only what the Recorder format can express is exported. Checks, extracts,
 * screenshots and scripts have no Recorder equivalent and are skipped with a
 * warning; `check` steps with `toContainText` / `toHaveValue` map to a
 * `waitForElement` with element properties (the same shape the importer reads).
 */

export interface ChromeRecording {
  title: string;
  steps: Record<string, unknown>[];
}

export interface ExportResult {
  recording: ChromeRecording;
  warnings: ImportWarning[];
}

function selectorsFor({ target }: { target: Target }): string[][] {
  const locators: Locator[] = [
    primaryLocator({ target }),
    ...(target.fallbacks ?? []),
  ];
  const selectors: string[][] = [];
  for (const locator of locators) {
    const selector = recorderSelectorForLocator({ locator });
    if (selector) selectors.push(selector);
  }
  return selectors;
}

export function exportChromeRecording({
  steps,
  title,
  viewport,
}: {
  steps: readonly BrowserStep[];
  title?: string;
  viewport?: RecorderViewport;
}): ExportResult {
  const warnings: ImportWarning[] = [];
  const out: Record<string, unknown>[] = [];

  if (viewport) {
    out.push({
      type: "setViewport",
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      isMobile: viewport.isMobile === true,
      hasTouch: viewport.isMobile === true,
      isLandscape: viewport.width > viewport.height,
    });
  }

  const skip = ({ index, step, why }: { index: number; step: BrowserStep; why: string }) => {
    warnings.push({
      recorderIndex: index,
      recorderType: step.type,
      message: `Step "${step.id}" was not exported: ${why}`,
    });
  };

  for (const [index, step] of steps.entries()) {
    const timeout =
      "timeoutMs" in step && step.timeoutMs !== undefined
        ? { timeout: step.timeoutMs }
        : {};
    switch (step.type) {
      case "goto": {
        out.push({
          type: "navigate",
          url: step.url,
          assertedEvents: [{ type: "navigation", url: step.url, title: "" }],
        });
        break;
      }
      case "click":
      case "dblclick":
      case "setChecked": {
        const selectors = selectorsFor({ target: step.target });
        if (selectors.length === 0) {
          skip({ index, step, why: "its element has no expressible selector" });
          break;
        }
        if (step.type === "setChecked") {
          warnings.push({
            recorderIndex: index,
            recorderType: step.type,
            message: `Step "${step.id}" is exported as a plain click; the Recorder has no check/uncheck`,
          });
        }
        out.push({
          type: step.type === "dblclick" ? "doubleClick" : "click",
          target: "main",
          selectors,
          offsetX: 1,
          offsetY: 1,
          ...(step.type === "click" && step.button === "right"
            ? { button: "secondary" }
            : {}),
          ...(step.type === "click" && step.button === "middle"
            ? { button: "auxiliary" }
            : {}),
          ...(step.type === "setChecked" ? {} : timeout),
        });
        break;
      }
      case "fill":
      case "select": {
        const selectors = selectorsFor({ target: step.target });
        if (selectors.length === 0) {
          skip({ index, step, why: "its element has no expressible selector" });
          break;
        }
        if (step.type === "select" && step.by !== undefined && step.by !== "value") {
          warnings.push({
            recorderIndex: index,
            recorderType: step.type,
            message: `Step "${step.id}" selects by ${step.by}; the Recorder stores the option value, so it may need adjusting`,
          });
        }
        out.push({
          type: "change",
          value: step.value,
          selectors,
          target: "main",
        });
        break;
      }
      case "press": {
        out.push(
          { type: "keyDown", target: "main", key: step.key },
          { type: "keyUp", key: step.key, target: "main" },
        );
        break;
      }
      case "hover": {
        const selectors = selectorsFor({ target: step.target });
        if (selectors.length === 0) {
          skip({ index, step, why: "its element has no expressible selector" });
          break;
        }
        out.push({ type: "hover", target: "main", selectors });
        break;
      }
      case "waitFor": {
        const selectors = selectorsFor({ target: step.target });
        if (selectors.length === 0) {
          skip({ index, step, why: "its element has no expressible selector" });
          break;
        }
        const gone = step.state === "hidden" || step.state === "detached";
        out.push({
          type: "waitForElement",
          target: "main",
          selectors,
          operator: gone ? "==" : ">=",
          count: gone ? 0 : 1,
          ...(gone ? {} : { visible: step.state === "visible" }),
          ...timeout,
        });
        break;
      }
      case "check": {
        const textual =
          step.target !== undefined &&
          !step.not &&
          typeof step.expected === "string" &&
          (step.matcher === "toContainText" || step.matcher === "toHaveValue");
        if (textual && step.target) {
          const selectors = selectorsFor({ target: step.target });
          if (selectors.length > 0) {
            out.push({
              type: "waitForElement",
              target: "main",
              selectors,
              operator: ">=",
              count: 1,
              visible: true,
              properties:
                step.matcher === "toContainText"
                  ? { innerText: step.expected }
                  : { value: step.expected },
              ...timeout,
            });
            break;
          }
        }
        skip({
          index,
          step,
          why: "the Recorder cannot express this check",
        });
        break;
      }
      case "extract":
      case "screenshot":
      case "script": {
        skip({
          index,
          step,
          why: `the Recorder has no ${step.type} step`,
        });
        break;
      }
    }
  }

  return {
    recording: { title: title ?? "Checkstack browser check", steps: out },
    warnings,
  };
}
