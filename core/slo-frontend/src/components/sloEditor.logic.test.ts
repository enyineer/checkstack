import { describe, expect, test } from "bun:test";
import { sloObjectiveEditForm, sloObjectiveForm, type SloObjective } from "@checkstack/slo-common";
import {
  NEW_SLO_DEFAULTS,
  sloEditorInitialValue,
  sloEditorIsDirty,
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
