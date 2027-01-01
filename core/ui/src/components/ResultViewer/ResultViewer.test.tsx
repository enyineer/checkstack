import "@checkstack/test-dom-setup";
import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import { act, fireEvent, render, within } from "@testing-library/react";
import type { ResultEnvelope } from "@checkstack/common";
import { ResultViewer } from "./ResultViewer";
import { ResultVerdictLine, TimingPanel } from "./Panels";
import { ResultValue } from "./ResultValue";

// happy-dom has no layout; give scroll containers a size so the virtualizer
// mounts rows.
const sizeProps = ["offsetHeight", "offsetWidth", "clientHeight", "clientWidth"] as const;
const originals = sizeProps.map((prop) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop));
beforeAll(() => {
  for (const prop of sizeProps) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, get: () => 600 });
  }
});
afterAll(() => {
  sizeProps.forEach((prop, index) => {
    const original = originals[index];
    if (original) Object.defineProperty(HTMLElement.prototype, prop, original);
  });
});

/**
 * Type into a controlled input. Under Bun, react-dom is evaluated before the
 * DOM setup, so React detects a value change on keyup (see
 * storedSecretMarker.test.tsx).
 */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

/** The clickable value of a tree row in pick mode. */
function pickTrigger({
  getAllByRole,
  path,
}: {
  getAllByRole: (role: string) => HTMLElement[];
  path: string;
}): HTMLElement {
  const row = getAllByRole("treeitem").find((item) => item.dataset.path === path);
  const trigger = row?.querySelector<HTMLElement>("[data-pick-trigger]");
  if (!trigger) throw new Error(`no pick trigger for ${path}`);
  return trigger;
}

const jsonResult: ResultEnvelope = {
  verdict: "failed",
  summary: "status should be \"ok\"",
  durationMs: 312,
  sections: [
    {
      kind: "body",
      id: "body",
      label: "Body",
      contentType: "application/json",
      text: JSON.stringify({ data: { status: "down", count: 3 } }),
      byteLength: 40,
    },
    { kind: "headers", id: "headers", label: "Headers", entries: [["Authorization", "****"]], masked: ["authorization"] },
  ],
  rules: [
    {
      ruleId: "r1",
      field: "body",
      jsonPath: "$.data.status",
      operator: "equals",
      value: "ok",
      state: "fail",
      actual: '"down"',
      actualType: "string",
      location: { sectionId: "body", path: "$.data.status" },
    },
  ],
  decidedBy: ["r1"],
};

describe("ResultViewer", () => {
  it("renders the verdict, the rule and an ARIA tree with true positions", () => {
    const { getAllByText, getByText, getByRole, getAllByRole } = render(<ResultViewer result={jsonResult} />);
    expect(getAllByText("Failed").length).toBeGreaterThan(0);
    expect(getByText("decided the verdict")).toBeTruthy();
    expect(getByRole("tree", { name: "Body" })).toBeTruthy();
    const items = getAllByRole("treeitem");
    const status = items.find((item) => item.dataset.path === "$.data.status")!;
    expect(status.getAttribute("aria-level")).toBe("2");
    expect(status.getAttribute("aria-setsize")).toBe("2");
    expect(status.getAttribute("aria-posinset")).toBe("1");
    // Failing value is linked to its rule sentence.
    const describedBy = status.getAttribute("aria-describedby")!;
    expect(document.getElementById(describedBy)?.textContent).toContain("Field data.status in the body is");
    // Exactly one row is a tab stop (roving tabindex).
    expect(items.filter((item) => item.tabIndex === 0)).toHaveLength(1);
  });

  it("names an enum value and wraps a long text, with no stored key in sight", () => {
    const long = `Log in: ${"no route to the host ".repeat(8)}`.trim();
    const result: ResultEnvelope = {
      verdict: "failed",
      summary: "Could not connect",
      sections: [
        {
          kind: "value" as const,
          id: "metrics",
          label: "Metrics",
          value: { failureClass: "transport", failureReason: long },
        },
      ],
      assertable: [
        { field: "failureClass", label: "Kind of failure", symptom: "failed", kind: "string" as const, enumLabels: { transport: "Could not connect" }, sectionId: "metrics" },
        { field: "failureReason", label: "Failure reason", symptom: "failed", kind: "string" as const, sectionId: "metrics" },
      ],
    };
    const { getAllByRole } = render(<ResultViewer result={result} />);
    const row = (path: string) => getAllByRole("treeitem").find((item) => item.dataset.path === path)!;
    expect(row("$.failureClass").textContent).toBe("Kind of failure: Could not connect");
    const reason = row("$.failureReason");
    expect(reason.textContent).not.toContain("failureReason");
    // `whitespace-pre` on the row cut every long value at the edge of the card.
    expect(reason.className).not.toMatch(/whitespace-pre(?!-)/);
    expect(reason.querySelector(".whitespace-pre-wrap")).not.toBeNull();
  });

  it("leads a labeled field with its label, without the stored key", () => {
    // Regression: rows read "statusCode (Status code)", camelCase first.
    const metrics: ResultEnvelope = {
      verdict: "passed",
      summary: "Status code is 200",
      sections: [
        { kind: "value", id: "metrics", label: "Metrics", value: { statusCode: 200 } },
      ],
      assertable: [{ field: "statusCode", label: "Status code", symptom: "had an unexpected value", kind: "number", sectionId: "metrics" }],
    };
    const { getAllByRole } = render(<ResultViewer result={metrics} />);
    const row = getAllByRole("treeitem").find((item) => item.dataset.path === "$.statusCode")!;
    expect(row.textContent).toBe("Status code: 200");
  });

  it("collapses and expands with the arrow keys", () => {
    const { getAllByRole } = render(<ResultViewer result={jsonResult} />);
    const data = getAllByRole("treeitem").find((item) => item.dataset.path === "$.data")!;
    expect(data.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(data, { key: "ArrowLeft" });
    const collapsed = getAllByRole("treeitem").find((item) => item.dataset.path === "$.data")!;
    expect(collapsed.getAttribute("aria-expanded")).toBe("false");
    expect(getAllByRole("treeitem")).toHaveLength(1);
  });

  it("opens a popover with the suggested rule on click, and adds it with Add rule", () => {
    const onPick = mock();
    const { getAllByRole, getByRole, getByText } = render(
      <ResultViewer result={jsonResult} mode="pick" onPick={onPick} />,
    );
    const value = pickTrigger({ getAllByRole, path: "$.data.status" });
    // Not a nested button inside the treeitem: the row owns the keyboard.
    expect(value.tagName).toBe("SPAN");
    fireEvent.click(value);
    expect(onPick).not.toHaveBeenCalled();
    expect(pickTrigger({ getAllByRole, path: "$.data.status" }).dataset.open).toBe("");
    expect(getByText('Field data.status is "down"')).toBeTruthy();
    fireEvent.click(getByRole("button", { name: "Add rule" }));
    expect(onPick).toHaveBeenCalledWith({
      sectionId: "body",
      path: "$.data.status",
      value: "down",
      suggestedOperator: "equals",
    });
  });

  it("keeps the popover open on the first click of a value in a row that was not active (N8)", async () => {
    const onPick = mock();
    const { getAllByRole, getByRole } = render(
      <ResultViewer result={jsonResult} mode="pick" onPick={onPick} />,
    );
    const rowAt = (path: string) => getAllByRole("treeitem").find((item) => item.dataset.path === path)!;
    // A real click focuses the row under the pointer first; the active row is
    // still the first one, so the tree used to pull focus back to it.
    act(() => rowAt("$.data").focus());
    act(() => rowAt("$.data.count").focus());
    fireEvent.click(pickTrigger({ getAllByRole, path: "$.data.count" }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(document.activeElement).not.toBe(rowAt("$.data"));
    expect(pickTrigger({ getAllByRole, path: "$.data.count" }).dataset.open).toBe("");
    fireEvent.click(getByRole("button", { name: "Add rule" }));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ path: "$.data.count", value: 3 }));
    // The clicked value's row is the active row now.
    expect(rowAt("$.data.count").getAttribute("tabindex")).toBe("0");
  });

  it("uses the host's describePick sentence in the popover", () => {
    const { getAllByRole, getByText } = render(
      <ResultViewer
        result={jsonResult}
        mode="pick"
        onPick={() => {}}
        describePick={(pick) => `Status should stay ${JSON.stringify(pick.value)}`}
      />,
    );
    fireEvent.click(pickTrigger({ getAllByRole, path: "$.data.status" }));
    expect(getByText('Status should stay "down"')).toBeTruthy();
  });

  it("adds the rule directly on Shift+click", () => {
    const onPick = mock();
    const { getAllByRole, queryByRole } = render(
      <ResultViewer result={jsonResult} mode="pick" onPick={onPick} />,
    );
    fireEvent.click(pickTrigger({ getAllByRole, path: "$.data.status" }), { shiftKey: true });
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ path: "$.data.status", value: "down" }));
    expect(queryByRole("button", { name: "Add rule" })).toBeNull();
  });

  it("opens the popover of the focused value with Enter, and adds directly with Shift+Enter", () => {
    const onPick = mock();
    const { getAllByRole, getByRole } = render(<ResultViewer result={jsonResult} mode="pick" onPick={onPick} />);
    const count = getAllByRole("treeitem").find((item) => item.dataset.path === "$.data.count")!;
    fireEvent.keyDown(count, { key: "Enter" });
    expect(onPick).not.toHaveBeenCalled();
    expect(getByRole("button", { name: "Add rule" })).toBeTruthy();
    fireEvent.click(getByRole("button", { name: "Add rule" }));
    expect(onPick).toHaveBeenCalledTimes(1);
    const again = getAllByRole("treeitem").find((item) => item.dataset.path === "$.data.count")!;
    fireEvent.keyDown(again, { key: "Enter", shiftKey: true });
    expect(onPick).toHaveBeenCalledTimes(2);
    expect(onPick).toHaveBeenLastCalledWith(expect.objectContaining({ path: "$.data.count", value: 3 }));
  });

  it("is an ARIA tree with one tab stop and levels", () => {
    const { getByRole, getAllByRole } = render(<ResultViewer result={jsonResult} mode="pick" onPick={() => {}} />);
    expect(getByRole("tree")).toBeTruthy();
    const items = getAllByRole("treeitem");
    expect(items.filter((item) => item.getAttribute("tabindex") === "0")).toHaveLength(1);
    const data = items.find((item) => item.dataset.path === "$.data")!;
    expect(data.getAttribute("aria-level")).toBe("1");
    expect(data.getAttribute("aria-expanded")).toBe("true");
    const status = items.find((item) => item.dataset.path === "$.data.status")!;
    expect(status.getAttribute("aria-level")).toBe("2");
    fireEvent.keyDown(data, { key: "ArrowDown" });
    expect(getAllByRole("treeitem").find((item) => item.dataset.path === "$.data.status")!.getAttribute("tabindex")).toBe("0");
  });

  it("filters by JSONPath and reports the match count", () => {
    const { getByLabelText, getByText } = render(<ResultViewer result={jsonResult} />);
    typeInto(getByLabelText(/^Search text or a path/), "$.data.*");
    expect(getByText("This path matches 2 values")).toBeTruthy();
  });

  it("falls back to the standard view when the custom view throws or returns undefined", () => {
    const thrower = () => {
      throw new Error("boom");
    };
    const originalError = console.error;
    console.error = () => {};
    try {
      const { getByRole } = render(<ResultViewer result={jsonResult} renderCustomView={thrower} />);
      expect(getByRole("tree", { name: "Body" })).toBeTruthy();
    } finally {
      console.error = originalError;
    }
    const { getAllByRole } = render(<ResultViewer result={jsonResult} renderCustomView={() => undefined} />);
    expect(getAllByRole("tree").length).toBeGreaterThan(0);
  });

  it("renders a custom view when it returns content", () => {
    const { getByText } = render(
      <ResultViewer result={jsonResult} renderCustomView={({ highlights }) => <p>custom {highlights.length}</p>} />,
    );
    expect(getByText("custom 1")).toBeTruthy();
  });

  it("hands the custom view the standard sections to render beside it", () => {
    const { getByText, getByRole } = render(
      <ResultViewer
        result={jsonResult}
        renderCustomView={({ standard }) => (
          <div>
            <p>custom part</p>
            {standard}
          </div>
        )}
      />,
    );
    expect(getByText("custom part")).toBeTruthy();
    expect(getByRole("tree", { name: "Body" })).toBeTruthy();
  });

  it("ResultValue shows a value tree without a verdict and toggles raw", () => {
    const { getByRole, queryByRole, getByText } = render(
      <ResultValue value={{ a: 1 }} label="Attributes" />,
    );
    expect(getByRole("tree", { name: "Attributes" })).toBeTruthy();
    fireEvent.click(getByRole("button", { name: "Raw" }));
    expect(queryByRole("tree", { name: "Attributes" })).toBeNull();
    expect(getByText(/"a": 1/)).toBeTruthy();
  });

  it("runs again with the r shortcut", () => {
    const onRunAgain = mock();
    const { getAllByRole } = render(<ResultViewer result={jsonResult} onRunAgain={onRunAgain} />);
    fireEvent.keyDown(getAllByRole("treeitem")[0]!, { key: "r" });
    expect(onRunAgain).toHaveBeenCalledTimes(1);
  });

  it("notes masked headers", () => {
    const { getByRole, getByText } = render(<ResultViewer result={jsonResult} />);
    fireEvent.click(getByRole("tab", { name: /Headers/ }));
    expect(getByText("(masked: sensitive header)")).toBeTruthy();
  });

  it("shows a stage stepper and the raw error for transport failures", () => {
    const { getByText, getByLabelText } = render(
      <ResultViewer
        result={{
          verdict: "transportFailure",
          summary: "Connection refused",
          stage: {
            steps: [
              { id: "dns", label: "DNS", status: "ok" },
              { id: "connect", label: "Connect", status: "failed" },
              { id: "tls", label: "TLS", status: "notReached" },
            ],
            rawError: "ECONNREFUSED 10.0.0.1:443",
          },
          sections: [],
        }}
      />,
    );
    expect(getByLabelText("Transport stages")).toBeTruthy();
    expect(getByText("ECONNREFUSED 10.0.0.1:443")).toBeTruthy();
    expect(getByText(": not reached")).toBeTruthy();
  });
});

describe("ResultViewer header in a narrow panel", () => {
  it("lets the summary wrap onto its own line instead of collapsing", () => {
    // Regression: in the automation step test and the health check Test panel
    // the summary shrank to "S…" (flex-1 = basis 0) next to the buttons. A
    // fixed basis makes the wrapping header move it to its own line.
    const { getByTestId } = render(<ResultViewer result={jsonResult} />);
    const summary = getByTestId("result-summary");
    expect(summary.className).toContain("basis-64");
    expect(summary.className).not.toContain("flex-1");
  });
});

describe("ResultVerdictLine", () => {
  it("says passed with the duration", () => {
    const { getByText } = render(
      <ResultVerdictLine result={{ verdict: "passed", summary: "ok", durationMs: 312 }} />,
    );
    expect(getByText("Test passed in 312 ms")).toBeTruthy();
  });

  it("names the failing stage and shows the raw error with a copy button", () => {
    const { getByText, getByRole } = render(
      <ResultVerdictLine
        result={{
          verdict: "transportFailure",
          summary: "refused",
          stage: { steps: [{ id: "connect", label: "Connect", status: "failed" }], rawError: "ECONNREFUSED" },
        }}
      />,
    );
    expect(getByText("Test failed at Connect")).toBeTruthy();
    expect(getByText("ECONNREFUSED")).toBeTruthy();
    expect(getByRole("button", { name: "Copy error" })).toBeTruthy();
  });
});

describe("ResultValue with an empty value", () => {
  it("renders a labeled group, not a tree without tree items", () => {
    const { queryByRole, getByRole } = render(<ResultValue value={[]} label="Stored rules" />);
    expect(queryByRole("tree")).toBeNull();
    const group = getByRole("group", { name: "Stored rules" });
    expect(group.textContent).toContain("Empty list");
  });
});

// Regression (final UX critique L11): the timing showed bars and then a table
// of the same numbers.
describe("TimingPanel", () => {
  it("shows each phase once, with its bar and duration, and the total", () => {
    const { container, getAllByText, getByText } = render(
      <TimingPanel
        timings={{
          phases: [
            { id: "dns", label: "DNS", ms: 1 },
            { id: "connect", label: "Connect", ms: 10 },
          ],
        }}
      />,
    );
    expect(container.querySelector("table")).toBeNull();
    expect(getAllByText("DNS")).toHaveLength(1);
    expect(getAllByText("Connect")).toHaveLength(1);
    expect(getByText("Total")).toBeTruthy();
    expect(container.querySelectorAll("li")).toHaveLength(2);
  });
});

// The run detail's value tiles (which repeated every field) are gone, so the
// viewer itself names each check item that could not run (final UX critique
// L11 / H1).
describe("item errors", () => {
  it("names each check item that could not run, with its own why", () => {
    const { getByText, getByLabelText } = render(
      <ResultViewer
        result={{
          verdict: "failed",
          summary: "Script failed",
          sections: [],
          itemErrors: [{ itemId: "e1", itemLabel: "TypeScript script", message: "Disk almost full" }],
        }}
      />,
    );
    expect(getByLabelText("Check items that failed")).toBeTruthy();
    expect(getByText("TypeScript script failed:")).toBeTruthy();
    expect(getByText("Disk almost full")).toBeTruthy();
  });
});

describe("which rule decided (LATE-16)", () => {
  it("marks a failed rule, never one that passed", () => {
    const rule = { field: "statusCode", label: "Status code", operator: "equals" as const, value: 200 };
    const { getAllByText, getByText } = render(
      <ResultViewer
        result={{
          verdict: "failed",
          summary: "Down",
          sections: [],
          decidedBy: ["bad", "good"],
          rules: [
            { ...rule, ruleId: "bad", state: "fail", reason: "mismatch", actual: "503", actualType: "number" },
            { ...rule, ruleId: "good", state: "pass" },
          ],
        }}
      />,
    );
    expect(getAllByText("decided the verdict")).toHaveLength(1);
    expect(getByText("Got 503.")).toBeTruthy();
  });
});

// A check with several items of one collector (five pattern-occurrence
// collectors, two HTTP requests): each rule sits under its item, and a click
// on the item or the rule selects that item's tab.
describe("several check items", () => {
  const twoItems: ResultEnvelope = {
    verdict: "failed",
    summary: "“Player <*> was kicked” pattern: occurrences 1, expected less than 1",
    sections: [
      { kind: "value", id: "collector:a", label: "“Player <*> joined” pattern", value: { occurrenceCount: 2 } },
      { kind: "value", id: "collector:b", label: "“Player <*> was kicked” pattern", value: { occurrenceCount: 1 } },
    ],
    rules: [
      {
        ruleId: "ra",
        field: "occurrenceCount",
        label: "Occurrences",
        operator: "lessThan",
        value: 3,
        state: "pass",
        actual: "2",
        itemId: "a",
        itemLabel: "“Player <*> joined” pattern",
        location: { sectionId: "collector:a", path: "$.occurrenceCount" },
      },
      {
        ruleId: "rb",
        field: "occurrenceCount",
        label: "Occurrences",
        operator: "lessThan",
        value: 1,
        state: "fail",
        actual: "1",
        itemId: "b",
        itemLabel: "“Player <*> was kicked” pattern",
        location: { sectionId: "collector:b", path: "$.occurrenceCount" },
      },
    ],
    decidedBy: ["rb"],
  };

  it("groups the rules under each item, the failing item first", () => {
    const { getAllByTestId } = render(<ResultViewer result={twoItems} />);
    const items = getAllByTestId("rules-item");
    expect(items.map((item) => item.getAttribute("aria-label"))).toEqual([
      "“Player <*> was kicked” pattern",
      "“Player <*> joined” pattern",
    ]);
    expect(items[0]?.textContent).toContain("1 failing");
  });

  it("selects the item's tab from its heading", () => {
    const { getByRole } = render(<ResultViewer result={twoItems} />);
    // The failing item's tab is selected first.
    expect(getByRole("tab", { name: /was kicked/ }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(getByRole("button", { name: "“Player <*> joined” pattern" }));
    expect(getByRole("tab", { name: /joined/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("shows no filter box over a flat handful of fields", () => {
    const { queryByPlaceholderText } = render(<ResultViewer result={twoItems} />);
    expect(queryByPlaceholderText(/^Search text or a path/)).toBeNull();
  });

  it("wraps a long summary instead of cutting it off", () => {
    const { getByTestId } = render(<ResultViewer result={twoItems} />);
    const summary = getByTestId("result-summary");
    expect(summary.className).not.toContain("truncate");
    expect(summary.className).toContain("line-clamp-3");
  });
});

describe("captured screenshots", () => {
  const shot = (id: string, label: string) => ({
    kind: "body" as const,
    id,
    label,
    text: "AAAA",
    byteLength: 3,
    contentType: "image/jpeg",
    binary: true as const,
  });
  const withShots: ResultEnvelope = {
    verdict: "failed",
    summary: "Step 2 failed",
    sections: [
      { kind: "value", id: "e1", label: "Browser flow", value: { passed: false } },
      shot("e1-shot-1", "Screenshots · 1. Open the page"),
      shot("e1-shot-2", "Screenshots · 2. Click button 'Go'"),
    ],
  };

  it("shows pictures as ONE strip tab with labels, not a hex dump per picture", () => {
    const { getAllByRole, getByTestId, queryByLabelText } = render(<ResultViewer result={withShots} />);
    expect(getAllByRole("tab")).toHaveLength(2);
    expect(getAllByRole("tab")[1]?.textContent).toContain("Screenshots");
    expect(queryByLabelText("Hex preview")).toBeNull();
    fireEvent.click(getAllByRole("tab")[1]!);
    const strip = getByTestId("image-strip");
    expect(strip.textContent).toContain("1. Open the page");
    expect(strip.textContent).toContain("2. Click button 'Go'");
    expect(strip.querySelectorAll("img")).toHaveLength(2);
    expect(strip.querySelector("img")?.getAttribute("loading")).toBe("lazy");
  });

  it("opens a picture in a lightbox with previous and next", () => {
    const { getAllByRole, getByTestId, getByRole, getByText } = render(<ResultViewer result={withShots} />);
    fireEvent.click(getAllByRole("tab")[1]!);
    fireEvent.click(within(getByTestId("image-strip")).getByLabelText("Enlarge: 1. Open the page"));
    expect(getByRole("dialog").textContent).toContain("Screenshot 1 of 2");
    fireEvent.click(getByText("Next"));
    expect(getByRole("dialog").textContent).toContain("Screenshot 2 of 2");
    fireEvent.click(getByText("Next"));
    expect(getByRole("dialog").textContent).toContain("Screenshot 1 of 2");
  });

  it("draws a placeholder tile with the reason for an omitted screenshot, one tile per step", () => {
    const withGap: ResultEnvelope = {
      ...withShots,
      sections: [
        withShots.sections[0]!,
        withShots.sections[1]!,
        {
          kind: "body",
          id: "e1-shot-2",
          label: "Screenshots · 2. Click button 'Go'",
          text: "",
          byteLength: 0,
          contentType: "image/jpeg",
          binary: true,
          omitted: "No screenshot: larger than the 180 KB limit",
        },
      ],
    };
    const { getAllByRole, getByTestId } = render(<ResultViewer result={withGap} />);
    fireEvent.click(getAllByRole("tab")[1]!);
    const strip = getByTestId("image-strip");
    expect(strip.querySelectorAll("li")).toHaveLength(2);
    expect(strip.querySelectorAll("img")).toHaveLength(1);
    expect(within(strip).getByTestId("image-omitted").textContent).toContain(
      "No screenshot: larger than the 180 KB limit",
    );
    expect(strip.textContent).toContain("2. Click button 'Go'");
    // The placeholder has the picture tile's box, so the strip does not jump.
    const classes = within(strip).getByTestId("image-omitted").className;
    expect(classes).toContain("h-24");
    expect(classes).toContain("w-full");
  });

  it("number keys select display entries: the strip is one tab", () => {
    const more: ResultEnvelope = {
      ...withShots,
      sections: [...withShots.sections, { kind: "value", id: "e2", label: "Second item", value: { ok: true } }],
    };
    const { getAllByRole, container } = render(<ResultViewer result={more} />);
    expect(getAllByRole("tab")).toHaveLength(3);
    const root = container.firstElementChild as HTMLElement;
    fireEvent.keyDown(root, { key: "2" });
    expect(getAllByRole("tab")[1]?.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(root, { key: "3" });
    expect(getAllByRole("tab")[2]?.getAttribute("aria-selected")).toBe("true");
  });
});
