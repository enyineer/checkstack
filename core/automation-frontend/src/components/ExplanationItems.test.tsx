import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
import { ExplanationItems } from "./ExplanationItems";
import { explanationToText } from "../pages/explain-run-request";

const explanation = {
  verdict: "failed" as const,
  headline: "The run failed at \"Jira\".",
  items: [
    {
      kind: "filter" as const,
      tone: "error" as const,
      title: "The filter does not match",
      clauses: [
        {
          expression: "severity is high",
          code: 'trigger.payload.severity == "high"',
          passed: false,
          actual: "low",
        },
      ],
      suggestion: "Change the filter.",
      error: "HTTP 401 {\"message\":\"no\"}",
    },
  ],
};

describe("ExplanationItems", () => {
  it("shows the tone, the actual value and the suggestion", () => {
    const { getByText, container } = render(<ExplanationItems items={explanation.items} />);
    expect(getByText("The filter does not match")).toBeTruthy();
    expect(getByText("was: low")).toBeTruthy();
    expect(getByText("No")).toBeTruthy();
    expect(getByText(/Change the filter/)).toBeTruthy();
    expect(container.querySelector("[data-tone='error']")).not.toBeNull();
    // The raw error waits behind "Details".
    expect(container.textContent).not.toContain("HTTP 401");
    fireEvent.click(getByText("Details"));
    expect(container.textContent).toContain("HTTP 401");
  });
});

describe("ExplanationItems with a structured condition", () => {
  const items = [
    {
      kind: "condition" as const,
      tone: "error" as const,
      title: "Condition 1 is not met",
      clauses: [
        { expression: "At least one of these", passed: false, actual: "0 of 2", depth: 0 },
        { expression: "count is above 10", passed: false, actual: "4", expected: "11", depth: 1 },
        { expression: "This must not be the case", passed: false, depth: 1 },
        {
          expression: "Time is from 09:00 to 17:00 (UTC)",
          passed: true,
          actual: "Tue 10:00 (UTC)",
          detail: "Checked at Dec 22, 2026, 2:44:00 PM UTC.",
          detailParts: ["Checked at ", { time: new Date("2026-12-22T14:44:00Z") }, "."],
          depth: 2,
        },
      ],
    },
  ];

  it("indents nested parts and shows expected values and details", () => {
    const { container, getByText } = render(<ExplanationItems items={items} />);
    const rows = [...container.querySelectorAll("[data-depth]")];
    expect(rows.map((row) => row.getAttribute("data-depth"))).toEqual(["0", "1", "1", "2"]);
    expect(rows[0]?.className).not.toContain("border-l");
    expect(rows[1]?.className).toContain("border-l");
    expect(rows[3]?.className).toContain("ml-4");
    expect(getByText("needed: 11")).toBeTruthy();
    expect(container.querySelector("time")?.getAttribute("datetime")).toBe("2026-12-22T14:44:00.000Z");
  });

  it("indents nested parts in the assistant text", () => {
    const text = explanationToText({ explanation: { verdict: "failed", headline: "h", items } });
    expect(text).toContain("  no: At least one of these (was 0 of 2)");
    expect(text).toContain("    no: count is above 10 (was 4, needed 11)");
    expect(text).toContain("      yes: Time is from 09:00 to 17:00 (UTC) (was Tue 10:00 (UTC))");
  });
});

describe("explanationToText", () => {
  it("renders the explanation as plain text for the assistant", () => {
    const text = explanationToText({ explanation });
    expect(text).toContain("The run failed");
    expect(text).toContain("no: severity is high (was low)");
    expect(text).toContain("try: Change the filter.");
  });
});
