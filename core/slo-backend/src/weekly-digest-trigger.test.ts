import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { describe, expect, test } from "bun:test";
import { sloWeeklyDigestTrigger } from "./weekly-digest-trigger";

const top = (id: string) => ({
  systemId: `sys-${id}`,
  objectiveId: `slo-${id}`,
  systemName: `sys-${id}`,
  availability: 99,
  streakDays: 1,
});
const worst = (id: string) => ({
  systemId: `sys-${id}`,
  objectiveId: `slo-${id}`,
  systemName: `sys-${id}`,
  availability: 90,
  budgetRemainingPercent: 5,
});
const digest = {
  totalObjectives: 3,
  breachingCount: 1,
  atRiskCount: 1,
  healthyCount: 1,
  topPerformers: [top("open"), top("hidden-system"), top("hidden-slo")],
  worstPerformers: [worst("open"), worst("hidden-system"), worst("hidden-slo")],
  generatedAt: "2026-01-05T09:00:00.000Z",
};

describe("weekly digest trigger", () => {
  test("needs the rule to read objectives", () => {
    expect(
      sloWeeklyDigestTrigger.requiredAccessRules?.map((rule) => rule.qualifiedId),
    ).toEqual(["slo.slo.read"]);
  });

  test("leaves out private systems and objectives, and entries it cannot check", async () => {
    const visible = await sloWeeklyDigestTrigger.visiblePayload?.({
      payload: {
        ...digest,
        topPerformers: [
          ...digest.topPerformers,
          { systemName: "sys-old", availability: 99, streakDays: 1 },
        ],
      },
      runAsAccess: fakeRunAsAccess({
        accessRules: ["slo.slo.read", "catalog.system.read"],
        privateObjects: ["catalog.system:sys-hidden-system", "slo.slo:slo-hidden-slo"],
      }),
    });
    expect(visible).toEqual({
      ...digest,
      topPerformers: [top("open")],
      worstPerformers: [worst("open")],
    });
  });
});
