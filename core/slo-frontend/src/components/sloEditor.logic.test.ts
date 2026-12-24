import { describe, expect, test } from "bun:test";
import { sloObjectiveEditForm, sloObjectiveForm, type SloObjective } from "@checkstack/slo-common";
import {
  NEW_SLO_DEFAULTS,
  allowedDowntimeText,
  sloBudgetForm,
  sloBudgetSummary,
  sloEditorInitialValue,
  sloEditorIsDirty,
  sloEditorIssues,
  sloEditorSections,
  sloFieldErrors,
  sloScopeForm,
  sloScopeSummary,
  sloTargetForm,
  sloTargetSummary,
} from "./sloEditor.logic";

const objective: SloObjective = {
  id: "slo-1",
  systemId: "sys-1",
  healthCheckConfigurationId: null,
  target: 99.5,
  windowDays: 7,
  dependencyExclusion: "self-only",
  excludedDependencyIds: ["sys-2"],
  excludeMaintenanceWindows: true,
  burnRateThresholds: { warningPercent: 40, criticalPercent: 70, fastBurnMultiplier: 4 },
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("sloEditorInitialValue", () => {
  test("a new objective starts at 99.9% over 30 days with the form defaults", () => {
    expect(sloEditorInitialValue({})).toEqual(NEW_SLO_DEFAULTS);
    expect(NEW_SLO_DEFAULTS).toMatchObject({
      target: 99.9,
      windowDays: 30,
      dependencyExclusion: "strict",
      excludeMaintenanceWindows: false,
    });
    // Only the system is missing, so the form asks for exactly that.
    const result = sloObjectiveForm.schema.safeParse(sloEditorInitialValue({}));
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual(["systemId"]);
  });

  test("pre-selects the system when given", () => {
    const value = sloEditorInitialValue({ initialSystemId: "sys-9" });
    expect(sloObjectiveForm.schema.safeParse(value).success).toBe(true);
  });

  test("an existing objective seeds every editable field (and stays valid)", () => {
    const value = sloEditorInitialValue({ objective });
    expect(value).not.toHaveProperty("systemId");
    expect(sloObjectiveEditForm.schema.parse(value)).toEqual({
      target: 99.5,
      windowDays: 7,
      dependencyExclusion: "self-only",
      excludedDependencyIds: ["sys-2"],
      excludeMaintenanceWindows: true,
      burnRateThresholds: { warningPercent: 40, criticalPercent: 70, fastBurnMultiplier: 4 },
    });
  });
});

describe("sloEditorIsDirty", () => {
  test("ignores key order and undefined entries", () => {
    expect(
      sloEditorIsDirty({
        value: { windowDays: 30, target: 99.9, extra: undefined },
        initialValue: { target: 99.9, windowDays: 30 },
      }),
    ).toBe(false);
  });

  test("sees a changed nested value", () => {
    const initialValue = sloEditorInitialValue({ objective });
    expect(
      sloEditorIsDirty({
        value: { ...initialValue, burnRateThresholds: { warningPercent: 41, criticalPercent: 70, fastBurnMultiplier: 4 } },
        initialValue,
      }),
    ).toBe(true);
  });
});

describe("sloEditorSections", () => {
  test("create asks what to measure first and ends with ownership", () => {
    expect(sloEditorSections({ mode: "create" }).map((section) => section.id)).toEqual([
      "scope",
      "objective",
      "budget",
      "ownership",
    ]);
  });

  test("edit has no ownership section (the owner is set at create)", () => {
    expect(sloEditorSections({ mode: "edit" }).map((section) => section.id)).toEqual([
      "scope",
      "objective",
      "budget",
    ]);
  });
});

describe("the per-section forms", () => {
  test("together hold every field of the SLO form exactly once", () => {
    const keys = [sloScopeForm, sloTargetForm, sloBudgetForm].flatMap((form) =>
      Object.keys(form.schema.shape),
    );
    expect(keys.toSorted()).toEqual(Object.keys(sloObjectiveForm.schema.shape).toSorted());
  });
});

describe("sloEditorIssues", () => {
  test("a new SLO without a system is blocked in What to measure, on the system field", () => {
    const issues = sloEditorIssues({ mode: "create", value: sloEditorInitialValue({}) });
    expect(issues).toEqual([
      {
        section: "scope",
        anchor: "slo-systemId",
        message: "Choose a system.",
        path: "systemId",
      },
    ]);
  });

  test("a valid new SLO has no blockers", () => {
    expect(
      sloEditorIssues({ mode: "create", value: sloEditorInitialValue({ initialSystemId: "sys-1" }) }),
    ).toEqual([]);
  });

  test("an out-of-range target and window are blocked in Target, in page order", () => {
    const issues = sloEditorIssues({
      mode: "create",
      value: { ...sloEditorInitialValue({}), target: 150, windowDays: 0 },
    });
    expect(issues.map((issue) => [issue.section, issue.anchor])).toEqual([
      ["scope", "slo-systemId"],
      ["objective", "slo-target"],
      ["objective", "slo-windowDays"],
    ]);
    expect(issues[1]?.message).toBe("Enter a number from 0 to 100%.");
    expect(issues[2]?.message).toBe("Enter a time from 1 day to 3650 days.");
  });

  test("edit validates without the fixed scope", () => {
    expect(sloEditorIssues({ mode: "edit", value: sloEditorInitialValue({ objective }) })).toEqual([]);
    const issues = sloEditorIssues({
      mode: "edit",
      value: { ...sloEditorInitialValue({ objective }), target: -5 },
    });
    expect(issues.map((issue) => issue.anchor)).toEqual(["slo-target"]);
  });

  test("sloFieldErrors keys the messages by field path", () => {
    const issues = sloEditorIssues({ mode: "create", value: sloEditorInitialValue({}) });
    expect(sloFieldErrors({ problems: issues })).toEqual({ systemId: "Choose a system." });
  });
});

describe("summaries", () => {
  test("allowedDowntimeText puts the error budget into words", () => {
    expect(allowedDowntimeText({ target: 99.9, windowDays: 30 })).toBe("about 43 minutes");
    expect(allowedDowntimeText({ target: 99, windowDays: 30 })).toBe("about 7.2 hours");
    expect(allowedDowntimeText({ target: 90, windowDays: 30 })).toBe("about 3 days");
    expect(allowedDowntimeText({ target: 100, windowDays: 30 })).toBe("no downtime");
    expect(allowedDowntimeText({ target: 99.9999, windowDays: 7 })).toBe("under a minute");
    expect(allowedDowntimeText({ target: 150, windowDays: 30 })).toBeUndefined();
    expect(allowedDowntimeText({ target: "x", windowDays: 30 })).toBeUndefined();
  });

  test("sloTargetSummary states the promise and what it allows", () => {
    expect(sloTargetSummary({ value: { target: 99.9, windowDays: 30 } })).toBe(
      "99.9% of checks healthy over 30 days, about 43 minutes of downtime allowed",
    );
    expect(sloTargetSummary({ value: {} })).toBe("No target set");
  });

  test("sloScopeSummary names the system and what is measured", () => {
    expect(sloScopeSummary({ systemName: "Checkout", hasHealthCheck: false })).toBe(
      "Checkout, overall availability",
    );
    expect(sloScopeSummary({ systemName: "Checkout", hasHealthCheck: true })).toBe(
      "Checkout, one health check",
    );
    expect(sloScopeSummary({ systemName: undefined, hasHealthCheck: false })).toBe("No system chosen");
  });

  test("sloBudgetSummary says how downtime counts", () => {
    expect(sloBudgetSummary({ value: NEW_SLO_DEFAULTS })).toBe(
      "Counts all downtime, planned maintenance included",
    );
    expect(
      sloBudgetSummary({ value: { dependencyExclusion: "self-only", excludeMaintenanceWindows: true } }),
    ).toBe("Ignores outages of dependencies, planned maintenance excluded");
  });
});
