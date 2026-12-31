import { describe, expect, it } from "bun:test";
import type { SystemWrite } from "../assignments/staged-systems.logic";
import {
  buildSavePlan,
  executeSavePlan,
  savedSystemIds,
  stepKey,
  type SaveStep,
} from "./save-plan.logic";

const associate = (
  systemId: string,
  systemName: string,
  retention?: { rawRetentionDays: number; hourlyRetentionDays: number; dailyRetentionDays: number },
): SystemWrite => ({
  kind: "associate",
  systemId,
  systemName,
  body: { configurationId: "", enabled: true, includeLocal: true },
  ...(retention ? { retention } : {}),
});

describe("buildSavePlan", () => {
  it("creates the check first, then systems, then plugin parts", () => {
    const steps = buildSavePlan({
      configurationId: undefined,
      configDirty: true,
      canCreateConfig: true,
      systemWrites: [associate("s1", "Payments")],
      parts: [{ id: "anomaly", label: "Anomaly defaults" }],
    });
    expect(steps.map(stepKey)).toEqual(["config", "system:s1", "part:anomaly"]);
    expect(steps[0]?.kind).toBe("createConfig");
  });

  it("creates through the first managed system when the caller may not create on their own", () => {
    const retention = { rawRetentionDays: 3, hourlyRetentionDays: 30, dailyRetentionDays: 365 };
    const steps = buildSavePlan({
      configurationId: undefined,
      configDirty: true,
      canCreateConfig: false,
      systemWrites: [associate("s1", "Payments", retention), associate("s2", "Billing")],
      parts: [],
    });
    expect(steps.map((step) => step.kind)).toEqual(["createAndAssign", "system", "system"]);
    expect(steps[1]?.kind === "system" && steps[1].write.kind).toBe("retention");
    expect(steps[2]?.kind === "system" && steps[2].write.systemId).toBe("s2");
  });

  it("updates only when the check changed and writes nothing when nothing changed", () => {
    expect(
      buildSavePlan({ configurationId: "c1", configDirty: false, canCreateConfig: true, systemWrites: [], parts: [] }),
    ).toEqual([]);
    expect(
      buildSavePlan({ configurationId: "c1", configDirty: true, canCreateConfig: true, systemWrites: [], parts: [] }),
    ).toEqual([{ kind: "updateConfig" }]);
  });
});

describe("executeSavePlan", () => {
  it("hands the created id to later steps and keeps going past a failing system", async () => {
    const seen: Array<[string, string | undefined]> = [];
    const steps: SaveStep[] = [
      { kind: "createConfig" },
      { kind: "system", write: associate("s1", "Payments") },
      { kind: "system", write: associate("s2", "Billing") },
      { kind: "part", partId: "p", label: "Anomaly defaults" },
    ];
    const outcome = await executeSavePlan({
      steps,
      configurationId: undefined,
      run: async ({ step, configurationId }) => {
        seen.push([stepKey(step), configurationId]);
        if (step.kind === "createConfig") return "new-id";
        if (step.kind === "system" && step.write.systemId === "s2") throw new Error("you cannot change this system");
      },
    });
    expect(outcome.configurationId).toBe("new-id");
    expect(outcome.aborted).toBe(false);
    expect(seen).toEqual([
      ["config", undefined],
      ["system:s1", "new-id"],
      ["system:s2", "new-id"],
      ["part:p", "new-id"],
    ]);
  });

  it("stops when the check step fails, so a retry can never duplicate the check", async () => {
    let calls = 0;
    const outcome = await executeSavePlan({
      steps: [{ kind: "createConfig" }, { kind: "system", write: associate("s1", "Payments") }],
      configurationId: undefined,
      run: async () => {
        calls += 1;
        throw new Error("Name taken");
      },
    });
    expect(calls).toBe(1);
    expect(outcome.aborted).toBe(true);
    expect(outcome.configurationId).toBeUndefined();
    // After a SUCCESSFUL create the id is known, so the retry plan updates.
    expect(
      buildSavePlan({ configurationId: "new-id", configDirty: true, canCreateConfig: true, systemWrites: [], parts: [] })[0]
        ?.kind,
    ).toBe("updateConfig");
  });
});

describe("savedSystemIds", () => {
  it("keeps the system of createAndAssign staged when its retention write failed", async () => {
    const retention = { rawRetentionDays: 3, hourlyRetentionDays: 30, dailyRetentionDays: 365 };
    const steps = buildSavePlan({
      configurationId: undefined,
      configDirty: true,
      canCreateConfig: false,
      systemWrites: [associate("s1", "Payments", retention), associate("s2", "Billing")],
      parts: [],
    });
    const { results } = await executeSavePlan({
      steps,
      configurationId: undefined,
      run: async ({ step }) => {
        if (step.kind === "createAndAssign") return "c1";
        if (step.kind === "system" && step.write.kind === "retention") throw new Error("nope");
      },
    });
    expect([...savedSystemIds({ steps, results })]).toEqual(["s2"]);
  });
});
