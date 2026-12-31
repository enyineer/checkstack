import { runAsProblems } from "@checkstack/automation-backend-api";
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { expect, test } from "bun:test";
import { sloAchievementTrigger } from "./achievement-trigger";

test("an unlocked achievement needs the system and its SLOs", async () => {
  const problems = (account: Parameters<typeof fakeRunAsAccess>[0]) =>
    runAsProblems({
      runAsAccess: fakeRunAsAccess(account),
      requires:
        sloAchievementTrigger.reads?.({
          payload: { systemId: "sys-1", achievement: "first_steps" },
        }) ?? [],
    });
  expect(await problems({ accessRules: ["catalog.system.read"] })).toHaveLength(1);
  expect(
    await problems({ accessRules: ["catalog.system.read", "slo.slo.read"] }),
  ).toEqual([]);
  expect(
    await problems({ accessRules: [], roles: { "catalog.system:sys-1": "read" } }),
  ).toEqual([]);
});
