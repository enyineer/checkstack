import { describeTarget } from "./locator";
import type { ExpectedValue, BrowserStep } from "./steps";

function formatExpected({ expected }: { expected: ExpectedValue }): string {
  if (typeof expected === "number") return String(expected);
  if (typeof expected === "string") return `'${expected}'`;
  return `/${expected.regex}/${expected.flags ?? ""}`;
}

function isRegex(expected: ExpectedValue | undefined): boolean {
  return typeof expected === "object" && expected !== null;
}

function capitalize({ text }: { text: string }): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Plain-language sentence for a step, e.g. "Click button 'Sign in'" or
 * "Check that the page URL matches /dashboard/". Secret references are shown
 * as typed (`${{ secrets.X }}`), never resolved.
 */
export function describeStep({ step }: { step: BrowserStep }): string {
  switch (step.type) {
    case "goto": {
      return `Go to ${step.url}`;
    }
    case "click": {
      const verb =
        step.button === "right"
          ? "Right-click"
          : step.button === "middle"
            ? "Middle-click"
            : "Click";
      return `${verb} ${describeTarget({ target: step.target })}`;
    }
    case "dblclick": {
      return `Double-click ${describeTarget({ target: step.target })}`;
    }
    case "fill": {
      const shown = step.sensitive ? "a secret value" : `'${step.value}'`;
      return `Type ${shown} into ${describeTarget({ target: step.target })}`;
    }
    case "select": {
      const by = step.by === "label" ? "option " : step.by === "index" ? "option number " : "";
      return `Select ${by}'${step.value}' in ${describeTarget({ target: step.target })}`;
    }
    case "setChecked": {
      return `${step.checked ? "Check" : "Uncheck"} ${describeTarget({ target: step.target })}`;
    }
    case "press": {
      return step.target
        ? `Press ${step.key} on ${describeTarget({ target: step.target })}`
        : `Press ${step.key}`;
    }
    case "hover": {
      return `Hover over ${describeTarget({ target: step.target })}`;
    }
    case "waitFor": {
      const state = {
        visible: "to be visible",
        hidden: "to be hidden",
        attached: "to be in the page",
        detached: "to be removed from the page",
      }[step.state];
      return `Wait for ${describeTarget({ target: step.target })} ${state}`;
    }
    case "check": {
      const negate = step.not ? "not " : "";
      const expected = step.expected;
      switch (step.matcher) {
        case "toHaveURL": {
          return expected === undefined
            ? "Check the page URL"
            : `Check that the page URL ${step.not ? "does not " : ""}${isRegex(expected) ? (step.not ? "match" : "matches") : step.not ? "equal" : "is"} ${formatExpected({ expected })}`;
        }
        case "toHaveTitle": {
          return expected === undefined
            ? "Check the page title"
            : `Check that the page title ${step.not ? "does not " : ""}${isRegex(expected) ? (step.not ? "match" : "matches") : step.not ? "equal" : "is"} ${formatExpected({ expected })}`;
        }
        default: {
          break;
        }
      }
      const subject = step.target ? describeTarget({ target: step.target }) : "the page";
      const predicate = (() => {
        switch (step.matcher) {
          case "toBeVisible": {
            return `is ${negate}visible`;
          }
          case "toBeHidden": {
            return `is ${negate}hidden`;
          }
          case "toBeEnabled": {
            return `is ${negate}enabled`;
          }
          case "toBeDisabled": {
            return `is ${negate}disabled`;
          }
          case "toBeChecked": {
            return `is ${negate}checked`;
          }
          case "toHaveText": {
            return `${step.not ? "does not have" : "has"} text ${expected === undefined ? "" : formatExpected({ expected })}`.trim();
          }
          case "toContainText": {
            return `${step.not ? "does not contain" : "contains"} text ${expected === undefined ? "" : formatExpected({ expected })}`.trim();
          }
          case "toHaveValue": {
            return `${step.not ? "does not have" : "has"} value ${expected === undefined ? "" : formatExpected({ expected })}`.trim();
          }
          case "toHaveCount": {
            return `${step.not ? "does not have" : "has"} ${expected === undefined ? "" : String(expected)} ${expected === 1 ? "match" : "matches"}`.replaceAll(/\s+/g, " ").trim();
          }
          default: {
            return step.matcher;
          }
        }
      })();
      return `Check that ${subject} ${predicate}`;
    }
    case "extract": {
      const variable = step.variable ?? "value";
      const source =
        step.from === "url"
          ? "the page URL"
          : step.from === "title"
            ? "the page title"
            : step.from === "attribute"
              ? `the '${step.attribute ?? ""}' attribute of ${step.target ? describeTarget({ target: step.target }) : "an element"}`
              : step.from === "count"
                ? `the number of matches of ${step.target ? describeTarget({ target: step.target }) : "an element"}`
                : `the ${step.from} of ${step.target ? describeTarget({ target: step.target }) : "an element"}`;
      return `Save ${source} as ${variable}`;
    }
    case "screenshot": {
      if (step.target) {
        return `Take a screenshot of ${describeTarget({ target: step.target })}`;
      }
      return step.fullPage ? "Take a full-page screenshot" : "Take a screenshot";
    }
    case "script": {
      return "Run a script";
    }
  }
}

/** The label to show for a step: its custom name, or the generated sentence. */
export function stepLabel({ step }: { step: BrowserStep }): string {
  return step.name ?? capitalize({ text: describeStep({ step }) });
}
