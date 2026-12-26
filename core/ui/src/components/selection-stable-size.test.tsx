import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import {
  isSizeAffectingUtility,
  sizeAffectingClassDiff,
} from "./selection-stable-size";
import { SegmentedControl } from "./SegmentedControl";
import { Tabs } from "./Tabs";
import { DurationInput } from "./DurationInput";
import { Stepper } from "./Stepper";
import { DataTableFilterBar } from "./DataTable/DataTableFilterBar";
import { SettingsSection } from "./SettingsPageLayout";
import { ConnectorTypePicker } from "./ConnectorSetup/ConnectorTypePicker";

afterEach(cleanup);

/**
 * Renders a control twice - once with option A selected, once with option B
 * selected - and returns option A's class list in both renders. Comparing the
 * SAME element across the two states isolates what selection changes (a
 * position-dependent class such as a first segment's missing divider is the
 * same in both).
 */
function classesInBothStates({
  renderWith,
  find,
}: {
  renderWith: (selected: "a" | "b") => React.ReactElement;
  find: (container: HTMLElement) => Element;
}): { selected: string; unselected: string } {
  const first = render(renderWith("a"));
  const selected = find(first.container).className;
  cleanup();
  const second = render(renderWith("b"));
  const unselected = find(second.container).className;
  return { selected, unselected };
}

function byText(container: HTMLElement, text: string): Element {
  const match = [...container.querySelectorAll("button, [role=tab], span")].find(
    (el) => el.textContent === text,
  );
  if (!match) throw new Error(`no element with text ${text}`);
  return match;
}

describe("isSizeAffectingUtility", () => {
  it("flags weight, padding, border width, text size and sizes", () => {
    for (const token of [
      "font-semibold",
      "font-bold",
      "hover:font-medium",
      "px-3",
      "py-0.5",
      "border",
      "border-b-2",
      "border-l",
      "text-sm",
      "h-7",
      "size-8",
      "gap-2",
    ]) {
      expect(isSizeAffectingUtility(token)).toBe(true);
    }
  });

  it("ignores color, fill and border color", () => {
    for (const token of [
      "bg-primary",
      "text-primary-foreground",
      "text-muted-foreground",
      "border-link",
      "border-transparent",
      "border-border-strong",
      "hover:bg-hover",
      "ring-2",
    ]) {
      expect(isSizeAffectingUtility(token)).toBe(false);
    }
  });
});

// Every selection-style control in @checkstack/ui: selecting an option must not
// change that option's box size, or a wrapping layout around the control
// reflows when the user clicks (the Backstage Links header jumped rows).
describe("selection never changes a control's size", () => {
  it("SegmentedControl", () => {
    const diff = sizeAffectingClassDiff(
      classesInBothStates({
        renderWith: (value) => (
          <SegmentedControl
            ariaLabel="Category"
            options={[
              { value: "a", label: "Claimed by annotation" },
              { value: "b", label: "Suggested" },
            ]}
            value={value}
            onValueChange={() => {}}
          />
        ),
        find: (container) => byText(container, "Claimed by annotation"),
      }),
    );
    expect(diff).toEqual([]);
  });

  it("SegmentedControl (small)", () => {
    const diff = sizeAffectingClassDiff(
      classesInBothStates({
        renderWith: (value) => (
          <SegmentedControl
            ariaLabel="Category"
            size="sm"
            options={[
              { value: "a", label: "Suggested" },
              { value: "b", label: "Rejected" },
            ]}
            value={value}
            onValueChange={() => {}}
          />
        ),
        find: (container) => byText(container, "Suggested"),
      }),
    );
    expect(diff).toEqual([]);
  });

  it("Tabs", () => {
    const diff = sizeAffectingClassDiff(
      classesInBothStates({
        renderWith: (value) => (
          <Tabs
            items={[
              { id: "a", label: "Overview" },
              { id: "b", label: "Settings" },
            ]}
            value={value}
            onValueChange={() => {}}
          />
        ),
        find: (container) => {
          const tab = container.querySelector("#tab-a");
          if (!tab) throw new Error("no tab");
          return tab;
        },
      }),
    );
    expect(diff).toEqual([]);
  });

  it("DurationInput presets", () => {
    const diff = sizeAffectingClassDiff(
      classesInBothStates({
        renderWith: (value) => (
          <DurationInput
            storedAs="s"
            presets={["30s", "1m"]}
            value={value === "a" ? 30 : 60}
            onValueChange={() => {}}
          />
        ),
        find: (container) => {
          const chip = container.querySelector(
            '[aria-label="Common values"] button',
          );
          if (!chip) throw new Error("no preset chip");
          return chip;
        },
      }),
    );
    expect(diff).toEqual([]);
  });

  it("DataTableFilterBar pills", () => {
    const diff = sizeAffectingClassDiff(
      classesInBothStates({
        renderWith: (value) => (
          <DataTableFilterBar
            noun={{ singular: "rule", plural: "rules" }}
            searchable={false}
            filters={{
              query: "",
              facets: value === "a" ? { state: "on" } : { state: "off" },
            }}
            onFiltersChange={() => {}}
            facets={[
              {
                id: "state",
                label: "State",
                kind: "pills",
                options: [
                  { value: "on", label: "Enabled" },
                  { value: "off", label: "Disabled" },
                ],
              },
            ]}
          />
        ),
        find: (container) => byText(container, "Enabled"),
      }),
    );
    expect(diff).toEqual([]);
  });

  it("Stepper titles and indicators", () => {
    const steps = [
      { id: "a", title: "Connect" },
      { id: "b", title: "Configure" },
      { id: "c", title: "Review" },
    ];
    // Step "Configure" is current (activeStep 1) vs upcoming (activeStep 0).
    const renderWith = (value: "a" | "b") => (
      <Stepper steps={steps} activeStep={value === "a" ? 1 : 0} />
    );
    const title = classesInBothStates({
      renderWith,
      find: (container) => byText(container, "Configure"),
    });
    expect(sizeAffectingClassDiff(title)).toEqual([]);
    const indicator = classesInBothStates({
      renderWith,
      find: (container) => byText(container, "2"),
    });
    expect(sizeAffectingClassDiff(indicator)).toEqual([]);
  });

  it("ConnectorTypePicker cards", () => {
    const options = [
      { id: "a", label: "Slack", description: "Post to a channel" },
      { id: "b", label: "Email", description: "Send mail" },
    ];
    const card = classesInBothStates({
      renderWith: (value) => <ConnectorTypePicker options={options} value={value} onValueChange={() => {}} />,
      find: (container) => {
        const match = container.querySelector('[role="radio"]');
        if (!match) throw new Error("no card");
        return match;
      },
    });
    expect(sizeAffectingClassDiff(card)).toEqual([]);
    // The name inside the card keeps its weight too.
    const name = classesInBothStates({
      renderWith: (value) => <ConnectorTypePicker options={options} value={value} onValueChange={() => {}} />,
      find: (container) => byText(container, "Slack"),
    });
    expect(sizeAffectingClassDiff(name)).toEqual([]);
  });
});

// The section header must not let the actions' width decide whether they share
// the title's row: the title block has a fixed flex-basis, so the wrap point
// depends on the container width alone, never on the description's length.
describe("SettingsSection header", () => {
  it("gives the title block a fixed basis and keeps actions from shrinking", () => {
    const { getByRole } = render(
      <SettingsSection
        id="links"
        title="Links"
        description="A long description that would otherwise push the actions down."
        actions={<button type="button">Act</button>}
      >
        body
      </SettingsSection>,
    );
    const heading = getByRole("heading", { name: "Links" });
    const titleBlock = heading.parentElement;
    expect(titleBlock?.className).toContain("basis-64");
    expect(titleBlock?.className).toContain("flex-1");
    const actions = getByRole("button", { name: "Act" }).parentElement;
    expect(actions?.className).toContain("shrink-0");
  });
});
