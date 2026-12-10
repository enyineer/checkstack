import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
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
        { expression: 'trigger.payload.severity == "high"', passed: false, actual: '"low"' },
      ],
      suggestion: "Change the filter.",
    },
  ],
};

describe("ExplanationItems", () => {
  it("shows the tone, the actual value and the suggestion", () => {
    const { getByText, container } = render(<ExplanationItems items={explanation.items} />);
    expect(getByText("The filter does not match")).toBeTruthy();
    expect(getByText(/actual: "low"/)).toBeTruthy();
    expect(getByText("fails")).toBeTruthy();
    expect(getByText(/Change the filter/)).toBeTruthy();
    expect(container.querySelector("[data-tone='error']")).not.toBeNull();
  });
});

describe("ExplanationItems with a structured condition", () => {
  const items = [
    {
      kind: "condition" as const,
      tone: "error" as const,
      title: "Condition 1 does not hold",
      clauses: [
        { expression: "At least one of these must hold", passed: false, actual: "0 of 2 hold", expected: "at least 1", depth: 0 },
        { expression: "trigger.payload.count is above 10", passed: false, actual: "4", expected: "above 10", depth: 1 },
        { expression: "Not: the part below must NOT hold", passed: false, actual: "it holds", depth: 1 },
        {
          expression: "Time is from 09:00 to 17:00 (UTC)",
          passed: true,
          actual: "Tue 10:00 (UTC)",
          detail: "Checked against the current time, read in the UTC timezone.",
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
    expect(getByText("expected: above 10")).toBeTruthy();
    expect(getByText(/read in the UTC timezone/)).toBeTruthy();
  });

  it("indents nested parts in the assistant text", () => {
    const text = explanationToText({ explanation: { verdict: "failed", headline: "h", items } });
    expect(text).toContain("  fails: At least one of these must hold (actual 0 of 2 hold, expected at least 1)");
    expect(text).toContain("    fails: trigger.payload.count is above 10 (actual 4, expected above 10)");
    expect(text).toContain("      holds: Time is from 09:00 to 17:00 (UTC) (actual Tue 10:00 (UTC))");
  });
});

describe("explanationToText", () => {
  it("renders the explanation as plain text for the assistant", () => {
    const text = explanationToText({ explanation });
    expect(text).toContain("The run failed");
    expect(text).toContain('fails: trigger.payload.severity == "high" (actual "low")');
    expect(text).toContain("try: Change the filter.");
  });
});
