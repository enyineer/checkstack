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

describe("explanationToText", () => {
  it("renders the explanation as plain text for the assistant", () => {
    const text = explanationToText({ explanation });
    expect(text).toContain("The run failed");
    expect(text).toContain('fails: trigger.payload.severity == "high" (actual "low")');
    expect(text).toContain("try: Change the filter.");
  });
});
