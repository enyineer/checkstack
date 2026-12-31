import {
  BROWSER_STEP_TYPES,
  generateStepId,
  type BrowserStep,
  type BrowserStepType,
} from "@checkstack/healthcheck-browser-common";
import type { StepTypeOption } from "@checkstack/ui";

/** The groups of the "Add step" picker, in display order. */
export const STEP_GROUPS = ["Navigate", "Interact", "Check", "Data", "Advanced"] as const;
export type StepGroup = (typeof STEP_GROUPS)[number];

export interface StepTypeInfo {
  type: BrowserStepType;
  label: string;
  group: StepGroup;
  /** Lucide icon name. */
  icon: string;
  description: string;
  keywords: readonly string[];
  /** Slug prefix of generated ids (`click_1`). */
  idBase: string;
}

/** Every step type with its picker group, icon and plain description. */
export const STEP_CATALOG: readonly StepTypeInfo[] = [
  {
    type: "goto",
    label: "Open a page",
    group: "Navigate",
    icon: "Globe",
    description: "Go to a URL and wait for the page to load.",
    keywords: ["goto", "navigate", "url", "visit"],
    idBase: "open",
  },
  {
    type: "click",
    label: "Click",
    group: "Interact",
    icon: "MousePointerClick",
    description: "Click a button, link or any element.",
    keywords: ["tap", "press button"],
    idBase: "click",
  },
  {
    type: "dblclick",
    label: "Double-click",
    group: "Interact",
    icon: "MousePointerClick",
    description: "Double-click an element.",
    keywords: ["double"],
    idBase: "dblclick",
  },
  {
    type: "fill",
    label: "Type into a field",
    group: "Interact",
    icon: "TextCursorInput",
    description: "Type text into an input. Passwords use a secret.",
    keywords: ["fill", "input", "password", "type", "text"],
    idBase: "fill",
  },
  {
    type: "select",
    label: "Choose an option",
    group: "Interact",
    icon: "ListChecks",
    description: "Choose an option in a dropdown.",
    keywords: ["select", "dropdown", "option"],
    idBase: "select",
  },
  {
    type: "setChecked",
    label: "Check or uncheck a box",
    group: "Interact",
    icon: "SquareCheck",
    description: "Tick or untick a checkbox or radio button.",
    keywords: ["checkbox", "radio", "toggle"],
    idBase: "checkbox",
  },
  {
    type: "press",
    label: "Press a key",
    group: "Interact",
    icon: "Keyboard",
    description: "Press Enter, Tab, Escape or a shortcut.",
    keywords: ["key", "keyboard", "enter"],
    idBase: "press",
  },
  {
    type: "hover",
    label: "Hover",
    group: "Interact",
    icon: "Hand",
    description: "Move the mouse over an element, for menus that open on hover.",
    keywords: ["mouse", "menu"],
    idBase: "hover",
  },
  {
    type: "waitFor",
    label: "Wait for an element",
    group: "Navigate",
    icon: "Hourglass",
    description: "Wait until an element is visible, hidden, added or removed. Most steps wait on their own.",
    keywords: ["wait", "appear", "disappear"],
    idBase: "wait",
  },
  {
    type: "check",
    label: "Check something",
    group: "Check",
    icon: "ShieldCheck",
    description: "Fail the check unless the page or an element looks right. Accepts a Playwright expect line.",
    keywords: ["assert", "expect", "verify", "visible", "text", "url", "title"],
    idBase: "check",
  },
  {
    type: "extract",
    label: "Save a value",
    group: "Data",
    icon: "Variable",
    description: "Read text, a value, an attribute, a count, the URL or the title for later steps.",
    keywords: ["extract", "variable", "read", "capture"],
    idBase: "read",
  },
  {
    type: "screenshot",
    label: "Take a screenshot",
    group: "Data",
    icon: "Camera",
    description: "Capture the page or one element.",
    keywords: ["picture", "image"],
    idBase: "screenshot",
  },
  {
    type: "script",
    label: "Run a script",
    group: "Advanced",
    icon: "Code",
    description: "JavaScript with Playwright page and expect, for logic the steps cannot express.",
    keywords: ["javascript", "code", "playwright"],
    idBase: "script",
  },
];

const INFO_BY_TYPE = new Map(STEP_CATALOG.map((info) => [info.type, info]));

export function stepTypeInfo({ type }: { type: BrowserStepType }): StepTypeInfo {
  const info = INFO_BY_TYPE.get(type);
  if (!info) throw new Error(`Unknown browser step type "${type}"`);
  return info;
}

/** Picker options, grouped by {@link STEP_GROUPS} order. */
export function stepPickerOptions(): StepTypeOption[] {
  return STEP_GROUPS.flatMap((group) =>
    STEP_CATALOG.filter((info) => info.group === group).map((info) => ({
      id: info.type,
      label: info.label,
      category: info.group,
      description: info.description,
      icon: info.icon as StepTypeOption["icon"],
      keywords: info.keywords,
    })),
  );
}

export function isBrowserStepType(value: string): value is BrowserStepType {
  return (BROWSER_STEP_TYPES as readonly string[]).includes(value);
}

/** A unique step id derived from the step type (`click_2`). */
export function newStepId({
  type,
  steps,
}: {
  type: BrowserStepType;
  steps: readonly BrowserStep[];
}): string {
  return generateStepId({
    base: stepTypeInfo({ type }).idBase,
    taken: new Set(steps.map((step) => step.id)),
  });
}

/** A new step of `type` with sensible, valid defaults. */
export function makeStep({
  type,
  id,
}: {
  type: BrowserStepType;
  id: string;
}): BrowserStep {
  switch (type) {
    case "goto": {
      return { id, type, url: "https://" };
    }
    case "click": {
      return { id, type, target: { role: "button" } };
    }
    case "dblclick": {
      return { id, type, target: { role: "button" } };
    }
    case "fill": {
      return { id, type, target: { role: "textbox" }, value: "" };
    }
    case "select": {
      return { id, type, target: { role: "combobox" }, value: "" };
    }
    case "setChecked": {
      return { id, type, target: { role: "checkbox" }, checked: true };
    }
    case "press": {
      return { id, type, key: "Enter" };
    }
    case "hover": {
      return { id, type, target: { role: "button" } };
    }
    case "waitFor": {
      return { id, type, target: { role: "heading" }, state: "visible" };
    }
    case "check": {
      return { id, type, matcher: "toBeVisible", target: { role: "heading" } };
    }
    case "extract": {
      return { id, type, from: "text", target: { role: "heading" }, variable: "value" };
    }
    case "screenshot": {
      return { id, type };
    }
    case "script": {
      return {
        id,
        type,
        code: "// page, expect, vars and secrets are in scope.\nawait expect(page).toHaveTitle(/./);\n",
      };
    }
  }
}

/** A copy of a step under a fresh unique id (Duplicate). */
export function cloneStep({
  step,
  steps,
}: {
  step: BrowserStep;
  steps: readonly BrowserStep[];
}): BrowserStep {
  const id = generateStepId({
    base: step.id,
    taken: new Set(steps.map((candidate) => candidate.id)),
  });
  return { ...structuredClone(step), id };
}
