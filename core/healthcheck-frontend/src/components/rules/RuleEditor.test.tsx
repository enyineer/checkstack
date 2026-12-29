import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { AssertableFieldDto } from "@checkstack/common";
import { RuleEditor, type AssertionItemInput } from "./RuleEditor";

/**
 * Markup-level guards for the rule editor (no DOM needed): the empty state,
 * the "All of" framing, groups, the verdict chips against a sample, the
 * severity chip only for Degraded, and the validation timing.
 */
const assertable: AssertableFieldDto[] = [
  { field: "statusCode", label: "Status code", symptom: "had an unexpected value", kind: "number" },
  { field: "body", label: "Response body", symptom: "had an unexpected value", kind: "json" },
];
const noop = () => {};
const render = (props: Partial<Parameters<typeof RuleEditor>[0]> & { value: AssertionItemInput[] }) =>
  renderToStaticMarkup(
    <RuleEditor assertable={assertable} onChange={noop} showAllIssues={false} idPrefix="t" {...props} />,
  );

describe("RuleEditor", () => {
  it("explains the empty state and offers the recommended rules", () => {
    const html = render({ value: [], defaults: [{ id: "d", field: "statusCode", operator: "lessThan", value: 400 }] });
    expect(html).toContain("No rules: a run passes as long as the check completes.");
    expect(html).toContain("Use the recommended rules");
    expect(html).toContain("Add rule");
    expect(render({ value: [] })).not.toContain("Use the recommended rules");
    expect(render({ value: [], readOnly: true })).not.toContain("Add rule");
  });

  it("flat mode offers rules only: no Add group button", () => {
    const value: AssertionItemInput[] = [{ id: "a", field: "statusCode", operator: "equals", value: 200 }];
    expect(render({ value })).toContain("Add group");
    const flat = render({ value, flat: true });
    expect(flat).toContain("Add rule");
    expect(flat).not.toContain("Add group");
  });

  it("a stored rule the server had to cut blocks Save only once the rules change", () => {
    const cut = { id: "a", field: "body", operator: "equals", value: "x", unreadable: "its expected value is cut" } as const;
    const edited: AssertionItemInput[] = [cut, { id: "b", field: "statusCode", operator: "equals", value: 200 }];
    expect(render({ value: [cut], saved: [cut], showAllIssues: true })).toContain("The stored rule cannot be shown as it is");
    expect(render({ value: edited, saved: [cut], showAllIssues: true })).toContain("Correct or remove this rule");
    expect(render({ value: [cut], showAllIssues: true })).toContain("Correct or remove this rule");
  });

  it("leaves a new number rule visibly empty, not looking like 'is 0'", () => {
    // Regression (final UX critique M15): an empty number value showed the
    // placeholder "0", so a fresh group read as "Status code is 0".
    const html = render({ value: [{ id: "a", field: "statusCode", operator: "equals" }] });
    expect(html).toContain('placeholder="number"');
    expect(html).not.toContain('placeholder="0"');
  });

  it("frames the set as All of, renders groups, and shows Degraded only when set", () => {
    const html = render({
      value: [
        { id: "a", field: "statusCode", operator: "equals", value: 200 },
        { kind: "group", id: "g", mode: "any", severity: "degraded", rules: [{ id: "b", field: "body", jsonPath: "$.ok", operator: "isTrue" }] },
      ],
    });
    expect(html).toContain("All of these must hold");
    expect(html).toContain("Any of these");
    expect(html).toContain("Add rule to this group");
    expect(html.match(/>Degraded</g)).toHaveLength(1);
    expect(html).not.toContain(">Unhealthy<");
  });

  it("shows live verdicts against the sample, grayed when stale", () => {
    const value: AssertionItemInput[] = [{ id: "a", field: "statusCode", operator: "equals", value: 200 }];
    const fresh = render({ value, sample: { values: { statusCode: 503 }, stale: false } });
    expect(fresh).toContain('data-verdict="fail"');
    expect(fresh).toContain("got 503");
    // Regression (final UX critique L2): no space before the comma ("Fails , got 503").
    expect(fresh).toMatch(/Fails,<\/span>/);
    expect(fresh).not.toContain("(stale)");
    expect(render({ value, sample: { values: { statusCode: 503 }, stale: true } })).toContain("(stale)");
  });

  it("keeps a fresh form quiet and shows every issue once the first Save / Test was attempted", () => {
    const value: AssertionItemInput[] = [{ id: "a", field: "statusCode", operator: "lessThan" }];
    expect(render({ value })).not.toContain("Enter the expected value.");
    const shown = render({ value, showAllIssues: true });
    expect(shown).toContain("Enter the expected value.");
    expect(shown).toContain('aria-invalid="true"');
  });

  it("renders sentences without controls when read-only", () => {
    const html = render({ value: [{ id: "a", field: "statusCode", operator: "equals", value: 200 }], readOnly: true });
    expect(html).toContain("Status code is 200");
    expect(html).not.toContain("Delete rule");
  });
});
