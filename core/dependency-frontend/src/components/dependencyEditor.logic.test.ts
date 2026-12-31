import { describe, expect, it } from "bun:test";

import {
  cycleSystemIds,
  edgeFormChanged,
  storedEdgeFields,
  usedForText,
  ANY_SCOPE,
  createErrorForDraft,
  newDependencyErrors,
  scopeAxisId,
  scopeAxisValue,
  scopeCellErrors,
  type ScopeCell,
} from "./dependencyEditor.logic";

const cell = (patch: Partial<ScopeCell>): ScopeCell => ({
  healthCheckId: null,
  environmentId: null,
  overrideImpactType: "critical",
  ...patch,
});

describe("scope axis values", () => {
  it("maps null to the any sentinel and back", () => {
    expect(scopeAxisValue({ id: null })).toBe(ANY_SCOPE);
    expect(scopeAxisId({ value: ANY_SCOPE })).toBeNull();
    expect(scopeAxisValue({ id: "hc-1" })).toBe("hc-1");
    expect(scopeAxisId({ value: "hc-1" })).toBe("hc-1");
  });
});

describe("scopeCellErrors", () => {
  it("accepts distinct slices", () => {
    const errors = scopeCellErrors({
      cells: [cell({}), cell({ healthCheckId: "a" }), cell({ environmentId: "prod" })],
    });
    expect(errors.size).toBe(0);
  });

  it("flags the later of two rows on the same slice, whatever the severity", () => {
    const errors = scopeCellErrors({
      cells: [
        cell({ healthCheckId: "a" }),
        cell({ healthCheckId: "b" }),
        cell({ healthCheckId: "a", overrideImpactType: "degraded" }),
      ],
    });
    expect([...errors.keys()]).toEqual([2]);
  });
});

describe("newDependencyErrors", () => {
  it("asks for a target instead of silently doing nothing", () => {
    expect(newDependencyErrors({ targetSystemId: undefined, cells: [] })).toEqual({
      target: "Choose the system this one depends on.",
    });
  });

  it("is empty for a valid draft", () => {
    expect(newDependencyErrors({ targetSystemId: "s2", cells: [cell({})] })).toEqual({});
  });

  it("reports duplicate scope rows", () => {
    expect(
      newDependencyErrors({ targetSystemId: "s2", cells: [cell({}), cell({})] }).scope,
    ).toBeDefined();
  });
});

describe("createErrorForDraft", () => {
  const error = new Error("circular chain: a -> b -> a");

  it("shows the error while the rejected upstream is still picked", () => {
    expect(
      createErrorForDraft({ error, submittedTargetId: "b", currentTargetId: "b" }),
    ).toBe(error);
  });

  it("drops a stale error once another upstream is picked", () => {
    expect(
      createErrorForDraft({ error, submittedTargetId: "b", currentTargetId: "c" }),
    ).toBeUndefined();
    expect(
      createErrorForDraft({ error, submittedTargetId: "b", currentTargetId: undefined }),
    ).toBeUndefined();
  });

  it("shows nothing without an error", () => {
    expect(
      createErrorForDraft({ error: null, submittedTargetId: "b", currentTargetId: "b" }),
    ).toBeUndefined();
  });
});

describe("cycleSystemIds", () => {
  const a = "11111111-1111-4111-8111-111111111111";
  const b = "22222222-2222-4222-8222-222222222222";

  it("reads the circle out of the server's answer, in order", () => {
    const error = Object.assign(new Error("It would form a circular chain."), {
      data: { code: "DEPENDENCY_CYCLE", systemIds: [a, b, a] },
    });
    expect(cycleSystemIds({ error })).toEqual([a, b, a]);
  });

  it("is empty for any other error", () => {
    expect(cycleSystemIds({ error: new Error(`No system ${a}`) })).toEqual([]);
  });
});

describe("usedForText", () => {
  it("labels the note, so it is never a bare word in brackets", () => {
    expect(usedForText({ label: "charges" })).toBe("Used for: charges");
    expect(usedForText({ label: " " })).toBeUndefined();
    expect(usedForText({ label: null })).toBeUndefined();
  });
});

describe("edgeFormChanged", () => {
  const dependency = {
    id: "d",
    sourceSystemId: "a",
    targetSystemId: "b",
    impactType: "critical",
    transitive: false,
    label: null,
    healthCheckRules: [{ id: "r", dependencyId: "d", ...cell({ healthCheckId: "h" }) }],
    createdAt: new Date(0),
    updatedAt: new Date(0),
  } satisfies Parameters<typeof edgeFormChanged>[0]["dependency"];
  const stored = storedEdgeFields({ dependency });

  it("is off for the stored values and after a change is taken back", () => {
    expect(edgeFormChanged({ dependency, form: stored })).toBe(false);
  });

  it("is on for each field", () => {
    expect(edgeFormChanged({ dependency, form: { ...stored, impactType: "degraded" } })).toBe(true);
    expect(edgeFormChanged({ dependency, form: { ...stored, transitive: true } })).toBe(true);
    expect(edgeFormChanged({ dependency, form: { ...stored, healthCheckRules: [] } })).toBe(true);
  });
});
