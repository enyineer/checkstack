import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type {
  PreviewTargetResult,
  Target,
  TargetDimension,
} from "@checkstack/automation-common";
import { TargetPickerView, type SubjectChoice, type TargetPreviewState } from "./TargetPicker";

const NAMES: Record<string, string> = {
  s1: "payments-api",
  s2: "checkout",
  g1: "payments",
  e1: "production",
};

const OPTIONS: Record<TargetDimension, Array<{ id: string; name: string }>> = {
  systems: [
    { id: "s1", name: "payments-api" },
    { id: "s2", name: "checkout" },
  ],
  groups: [{ id: "g1", name: "payments" }],
  environments: [{ id: "e1", name: "production" }],
  teams: [],
};

const previewResult: PreviewTargetResult = {
  available: true,
  systems: [],
  systemCount: 14,
  truncated: false,
  hiddenCount: 2,
  dimensions: [],
  environmentScope: { exclude: [] },
  issues: [{ path: ["target", "teams"], message: "This outcome cannot target teams." }],
};

/** Controlled harness, so changes flow back like in the editor. */
const Harness: React.FC<{
  initial?: Target;
  dimensions?: TargetDimension[];
  readOnly?: boolean;
  preview?: TargetPreviewState;
  subject?: SubjectChoice;
  changes: Array<Target | undefined>;
}> = ({ initial, dimensions = ["systems", "groups", "environments"], readOnly, preview, subject, changes }) => {
  const [value, setValue] = React.useState<Target | undefined>(initial);
  const [dimension, setDimension] = React.useState<TargetDimension>(dimensions[0]!);
  const [query, setQuery] = React.useState("");
  return (
    <TargetPickerView
      label="Which systems"
      value={value}
      onChange={
        readOnly
          ? undefined
          : (next) => {
              changes.push(next);
              setValue(next);
            }
      }
      dimensions={dimensions}
      activeDimension={dimension}
      onActiveDimensionChange={setDimension}
      query={query}
      onQueryChange={setQuery}
      options={{
        loading: false,
        available: true,
        options: OPTIONS[dimension].filter((o) => o.name.includes(query)),
      }}
      nameOf={({ id }) => NAMES[id]}
      preview={preview}
      subject={subject}
    />
  );
};

const searchBox = () => document.querySelector('input[aria-label^="Search"]') as HTMLInputElement;
const buttonNamed = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name) as
    | HTMLButtonElement
    | undefined;

const subjectChip = () =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("This run's system"));

describe("TargetPickerView", () => {
  afterEach(() => cleanup());

  it("adds with the keyboard and shows the pick as a named chip", () => {
    const changes: Array<Target | undefined> = [];
    render(<Harness changes={changes} />);
    // Focus first: React's legacy input polyfill (see TriggerFilterField
    // tests) tracks the focused element.
    act(() => {
      searchBox().focus();
      fireEvent.focusIn(searchBox());
    });
    act(() => {
      fireEvent.keyDown(searchBox(), { key: "ArrowDown" });
    });
    act(() => {
      fireEvent.keyDown(searchBox(), { key: "Enter" });
    });
    expect(changes.at(-1)).toEqual({ systems: ["s2"] });
    expect(document.querySelector('[aria-label="Remove checkout"]')).not.toBeNull();
    // The option is now selected for include.
    const option = document.querySelector('[role="option"][aria-selected="true"]');
    expect(option?.textContent).toContain("checkout");
  });

  it("offers only the given dimensions and labels environments as a scope", () => {
    const changes: Array<Target | undefined> = [];
    render(<Harness changes={changes} initial={{ groups: ["g1"], environments: ["e1"] }} />);
    const tabs = document.querySelector('[role="group"][aria-label="Select by"]');
    expect([...(tabs?.querySelectorAll("button") ?? [])].map((b) => b.textContent)).toEqual([
      "Systems",
      "Groups",
      "Environments",
    ]);
    expect(document.body.textContent).toContain("Limit to environments");
    expect(document.body.textContent).toContain("production");
    act(() => buttonNamed("Environments")!.click());
    expect(document.body.textContent).toContain("Environments limit the other choices");
  });

  it("excludes through the Exclude... section and removes chips", () => {
    const changes: Array<Target | undefined> = [];
    render(<Harness changes={changes} initial={{ groups: ["g1"] }} />);
    act(() => buttonNamed("Exclude...")!.click());
    // Add to: Exclude is now active; pick a system to leave out.
    const option = [...document.querySelectorAll('[role="option"]')].find((o) =>
      o.textContent?.includes("payments-api"),
    ) as HTMLElement;
    act(() => {
      fireEvent.mouseDown(option);
    });
    expect(changes.at(-1)).toEqual({ groups: ["g1"], exclude: { systems: ["s1"] } });
    act(() => (document.querySelector('[aria-label="Remove payments"]') as HTMLElement).click());
    expect(changes.at(-1)).toEqual({ exclude: { systems: ["s1"] } });
  });

  it("shows the live preview chip and the target's problems", () => {
    render(
      <Harness
        changes={[]}
        initial={{ systems: ["s1"] }}
        preview={{ loading: false, result: previewResult }}
      />,
    );
    expect(document.querySelector('[role="status"]')?.textContent).toBe(
      "Matches 14 systems · 2 hidden",
    );
    expect(document.body.textContent).toContain("This outcome cannot target teams.");
  });

  it("is read-only without onChange: chips, no search, no remove buttons", () => {
    render(<Harness changes={[]} readOnly initial={{ systems: ["s1"] }} />);
    expect(document.body.textContent).toContain("payments-api");
    expect(searchBox()).toBeNull();
    expect(document.querySelector('[aria-label^="Remove"]')).toBeNull();
  });

  it("offers This run's system as the first choice and switches it on and off", () => {
    const changes: Array<Target | undefined> = [];
    render(<Harness changes={changes} initial={{ groups: ["g1"], environments: ["e1"] }} subject={{ available: true }} />);
    const first = document.querySelector('[role="group"] button') as HTMLButtonElement;
    expect(first.textContent).toContain("This run's system");
    expect(first.getAttribute("aria-pressed")).toBe("false");
    act(() => first.click());
    expect(changes.at(-1)).toEqual({ subject: true, environments: ["e1"] });
    const pressed = subjectChip();
    expect(pressed?.getAttribute("aria-pressed")).toBe("true");
    act(() => (pressed as HTMLButtonElement).click());
    expect(changes.at(-1)).toEqual({ environments: ["e1"] });
  });

  it("disables This run's system with the reason when the automation never has one", () => {
    render(
      <Harness
        changes={[]}
        subject={{ available: false, reason: "No trigger of this automation is about a system." }}
      />,
    );
    const chip = subjectChip()!;
    expect(chip.disabled).toBe(true);
    expect(document.body.textContent).toContain("No trigger of this automation is about a system.");
  });

  it("does not offer This run's system without the subject prop (triggers)", () => {
    render(<Harness changes={[]} />);
    expect(subjectChip()).toBeUndefined();
  });
});
