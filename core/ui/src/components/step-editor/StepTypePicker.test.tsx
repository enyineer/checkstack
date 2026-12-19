import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import {
  StepTypePicker,
  type StepTypeOption,
  type StepTypePickerTab,
} from "./StepTypePicker";

afterEach(cleanup);

const tabs: StepTypePickerTab[] = [
  {
    id: "http",
    label: "HTTP",
    searchPlaceholder: "Search HTTP steps",
    emptyText: "No HTTP step matches.",
    options: [
      { id: "request", label: "Request", category: "Basics", description: "Send a request", keywords: ["curl"] },
      { id: "extract", label: "Extract", category: "Basics", description: "Pull a value out" },
      { id: "wait", label: "Wait", category: "Timing" },
    ],
  },
  {
    id: "browser",
    label: "Browser",
    searchPlaceholder: "Search browser steps",
    emptyText: "No browser step matches.",
    options: [{ id: "click", label: "Click", category: "Actions" }],
  },
];

function renderPicker({ narrow }: { narrow?: (id: string) => boolean } = {}) {
  const picked: StepTypeOption[] = [];
  const closed: boolean[] = [];
  render(
    <StepTypePicker
      open
      onOpenChange={(open) => closed.push(!open)}
      title="Add step"
      description="Pick a step type"
      tabs={tabs}
      onPick={(option) => picked.push(option)}
      narrow={narrow ? ({ option }) => narrow(option.id) : undefined}
    />,
  );
  return { picked, closed };
}

/**
 * Type into the picker the way a user does: printable keys pressed outside
 * the search box are appended to the query (and focus moves to the box).
 */
function typeQuery(text: string): void {
  for (const key of text) {
    fireEvent.keyDown(document.querySelector('[role="listbox"]')!, { key });
  }
}
const search = () => document.querySelector('input[aria-label="Search"]') as HTMLInputElement;
const options = () =>
  [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
const selected = () =>
  document.querySelector('[role="option"][aria-selected="true"]')?.textContent ?? "";

describe("StepTypePicker", () => {
  it("shows a labelled listbox of grouped options and highlights the first", () => {
    renderPicker();
    expect(document.querySelector('[role="listbox"]')!.getAttribute("aria-label")).toBe("HTTP");
    expect(document.querySelectorAll('[role="group"]')).toHaveLength(2);
    expect(options()[0]).toContain("Request");
    expect(selected()).toContain("Request");
    expect(search().getAttribute("aria-activedescendant")).toBe(
      document.querySelector('[role="option"][aria-selected="true"]')!.id,
    );
  });

  it("filters by the search text, including keywords", () => {
    renderPicker();
    typeQuery("curl");
    expect(options()).toHaveLength(1);
    expect(options()[0]).toContain("Request");
    typeQuery("zzz");
    expect(document.body.textContent).toContain("No HTTP step matches.");
  });

  it("moves the highlight with the arrow keys and picks with Enter", () => {
    const { picked, closed } = renderPicker();
    fireEvent.keyDown(search(), { key: "ArrowDown" });
    expect(selected()).toContain("Extract");
    fireEvent.keyDown(search(), { key: "ArrowUp" });
    fireEvent.keyDown(search(), { key: "ArrowUp" });
    expect(selected()).toContain("Wait");
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(picked.map((o) => o.id)).toEqual(["wait"]);
    expect(closed.at(-1)).toBe(true);
  });

  it("picks on click and switches tabs", () => {
    const { picked } = renderPicker();
    const browserTab = [...document.querySelectorAll('[role="tab"]')].find(
      (t) => t.textContent?.includes("Browser"),
    ) as HTMLElement;
    act(() => browserTab.click());
    expect(options()).toHaveLength(1);
    expect(search().placeholder).toBe("Search browser steps");
    act(() => (document.querySelector('[role="option"]') as HTMLElement).click());
    expect(picked.map((o) => o.id)).toEqual(["click"]);
  });

  it("narrows the options on top of the text match", () => {
    renderPicker({ narrow: (id) => id !== "extract" });
    expect(options().some((text) => text?.includes("Extract"))).toBe(false);
    expect(options()).toHaveLength(2);
  });

  it("shows the highlighted option's description in the preview", () => {
    renderPicker();
    expect(document.body.textContent).toContain("Send a request");
    fireEvent.keyDown(search(), { key: "ArrowDown" });
    expect(document.body.textContent).toContain("Pull a value out");
  });
});
