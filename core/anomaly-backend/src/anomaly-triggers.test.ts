import { runAsProblems } from "@checkstack/automation-backend-api";
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { describe, expect, it } from "bun:test";
import { anomalyEntity, type AnomalyEntityState } from "./anomaly-entity";
import { anomalyTriggers } from "./anomaly-triggers";

describe("what an anomaly asks of a service account", () => {
  it("is the anomaly rule for the triggers", () => {
    expect(anomalyTriggers).toHaveLength(2);
    for (const trigger of anomalyTriggers) {
      expect(trigger.requiredAccessRules?.map((rule) => rule.qualifiedId)).toEqual([
        "anomaly.anomaly_feed.read",
      ]);
    }
  });

  it("is the anomaly rule and the system for the state", async () => {
    const state: AnomalyEntityState = {
      systemId: "sys-1",
      environmentId: null,
      configurationId: "cfg-1",
      signal: "latencyMs",
      kind: "spike",
      state: "anomaly",
      active: true,
      suppressed: false,
      severity: "confirmed",
      startedAt: "2026-06-01T09:00:00.000Z",
      confirmedAt: null,
    };
    const problems = (accessRules: string[]) =>
      runAsProblems({
        runAsAccess: fakeRunAsAccess({ accessRules }),
        requires: anomalyEntity.readRequires?.({ id: "a-1", state, deleted: false }) ?? [],
      });
    expect(await problems(["catalog.system.read"])).toHaveLength(1);
    expect(await problems(["anomaly.anomaly_feed.read"])).toHaveLength(1);
    expect(
      await problems(["catalog.system.read", "anomaly.anomaly_feed.read"]),
    ).toEqual([]);
  });
});
