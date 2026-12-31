import { describe, expect, it } from "bun:test";
import { validateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
import { describeDraftIssue, draftForTest } from "./draft-issues";
import type { CollectorConfigEntry } from "./schemas";

const labelOf = () => "HTTP request";

/** What "Add group" seeds: a group with one rule that has no value yet. */
const seededDraft = (): CollectorConfigEntry[] => [
  {
    id: "c1",
    collectorId: "healthcheck-http.request",
    config: {},
    assertions: [
      { field: "statusCode", operator: "equals", value: 200 },
      {
        kind: "group",
        mode: "any",
        rules: [{ field: "body", operator: "contains" }],
      },
    ],
  },
];

describe("test runs and unfinished rules (UX re-check N4)", () => {
  it("skips the rule 'Add group' seeded, and says which in words", () => {
    const { collectors, skipped } = draftForTest({
      collectors: seededDraft(),
      collectorLabel: labelOf,
    });
    expect(collectors[0]?.assertions).toEqual([
      { field: "statusCode", operator: "equals", value: 200 },
    ]);
    expect(skipped).toEqual([
      'HTTP request: Rule 1 in group "Any of": enter the expected value',
    ]);
    // What is left validates, so the test can run.
    const set = normalizeAssertionSet(collectors[0]?.assertions ?? []);
    expect(validateAssertionSet({ set })).toEqual([]);
  });

  it("keeps finished and valueless rules, and a group with any rule left", () => {
    const { collectors, skipped } = draftForTest({
      collectors: [
        {
          id: "c1",
          collectorId: "x",
          config: {},
          assertions: [
            {
              kind: "group",
              mode: "all",
              label: "Body",
              rules: [
                { field: "body", operator: "exists" },
                { field: "body", operator: "contains" },
              ],
            },
          ],
        },
      ],
      collectorLabel: labelOf,
    });
    expect(collectors[0]?.assertions).toEqual([
      { kind: "group", mode: "all", label: "Body", rules: [{ field: "body", operator: "exists" }] },
    ]);
    expect(skipped).toEqual(['HTTP request: Rule 2 in group "Body": enter the expected value']);
  });

  it("names a blocking rule in words, never as an internal path", () => {
    const message = describeDraftIssue({
      issue: {
        path: ["collectors", 0, "assertions", 1, "rules", 0, "value"],
        message: "Enter the expected value.",
      },
      collectors: seededDraft(),
      collectorLabel: labelOf,
    });
    expect(message).toBe('HTTP request: Rule 1 in group "Any of": Enter the expected value.');
    expect(message).not.toMatch(/collectors\.\d/);
    expect(
      describeDraftIssue({
        issue: { path: ["collectors", 0, "assertions", 0, "value"], message: "Enter a number." },
        collectors: seededDraft(),
        collectorLabel: labelOf,
      }),
    ).toBe("HTTP request: Rule 1: Enter a number.");
    expect(
      describeDraftIssue({
        issue: { path: ["config", "url"], message: "Enter a URL." },
        collectors: seededDraft(),
        collectorLabel: labelOf,
      }),
    ).toBe("Enter a URL.");
  });
});
