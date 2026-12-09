import { describe, expect, test } from "bun:test";
import { healthCheckAccess } from "@checkstack/healthcheck-common";
import { anomalyAccess } from "./access";
import { anomalyContract } from "./rpc-contract";

interface Meta {
  userType?: string;
  access?: Array<{ id: string }>;
  instanceAccess?: { parentScope?: { action?: string; resourceType?: string } };
}

function metaFor(procName: keyof typeof anomalyContract): Meta {
  const proc = anomalyContract[procName] as unknown as Record<string, unknown>;
  return ((proc["~orpc"] as { meta?: Meta }).meta ?? {}) as Meta;
}

const ruleIds = (procName: keyof typeof anomalyContract) =>
  (metaFor(procName).access ?? []).map((rule) => rule.id);

describe("anomaly contract access levels", () => {
  test("suppress and unsuppress are OPERATE with READ on the system", () => {
    for (const procName of ["suppressAnomaly", "unsuppressAnomaly"] as const) {
      expect(ruleIds(procName)).toEqual([anomalyAccess.feed.operate.id]);
      expect(metaFor(procName).instanceAccess?.parentScope).toMatchObject({
        resourceType: "catalog.system",
        action: "read",
      });
    }
  });

  test("viewing a check's anomaly settings is health check configuration read", () => {
    expect(ruleIds("getAnomalyConfig")).toEqual([
      healthCheckAccess.configuration.read.id,
    ]);
    expect(ruleIds("getAnomalyAssignmentConfig")).toEqual([
      healthCheckAccess.configuration.read.id,
    ]);
  });

  test("changing settings stays the manage (edit) level", () => {
    expect(ruleIds("updateAnomalyConfig")).toEqual([anomalyAccess.feed.manage.id]);
    expect(ruleIds("updateAnomalyAssignmentConfig")).toEqual([
      anomalyAccess.feed.manage.id,
    ]);
  });

  test("muting notifications is personal: view level, scoped to a readable system", () => {
    for (const procName of [
      "muteAnomalyNotification",
      "unmuteAnomalyNotification",
    ] as const) {
      expect(ruleIds(procName)).toEqual([anomalyAccess.feed.read.id]);
      expect(metaFor(procName).instanceAccess?.parentScope).toMatchObject({
        resourceType: "catalog.system",
        action: "read",
      });
    }
  });
});
