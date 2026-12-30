import { describe, expect, it } from "bun:test";
import { Glob } from "bun";

/**
 * Guard (team channels): a team channel receives a notification only when
 * something VOUCHES that the team may read what it is about. A target type
 * with no read-access resolver is judged by its governed parents (an incident
 * by its systems); one with neither fails closed for teams, so its
 * notifications silently never reach any team channel.
 *
 * Every `defineNotificationTarget` must therefore be listed here as either
 * governed by its own resolver (and the resolver registration must name it) or
 * by the parent edges its owner records. Adding a target without deciding
 * this fails the test. Parent-governed targets are pinned behaviorally (real
 * subject builders, team read filter) in
 * `notification-target-parent-governance.test.ts`.
 */
const GOVERNANCE: Record<string, { by: "resolver"; registeredIn: string } | { by: "parents"; parent: string }> = {
  catalogSystemTarget: { by: "resolver", registeredIn: "core/catalog-backend/src/notification-access.ts" },
  catalogGroupTarget: { by: "resolver", registeredIn: "core/catalog-backend/src/notification-access.ts" },
  satelliteTarget: { by: "resolver", registeredIn: "core/satellite-backend/src/index.ts" },
  sloDigestTarget: { by: "resolver", registeredIn: "core/slo-backend/src/digest-notification.ts" },
  automationTarget: { by: "resolver", registeredIn: "core/automation-backend/src/notification-access.ts" },
  gitopsProviderTarget: { by: "resolver", registeredIn: "core/gitops-backend/src/notification-access.ts" },
  phoneProviderTarget: { by: "resolver", registeredIn: "core/voice-backend/src/notification-access.ts" },
  queueTarget: { by: "resolver", registeredIn: "core/queue-backend/src/notification-access.ts" },
  scriptPackagesTarget: { by: "resolver", registeredIn: "core/script-packages-backend/src/notification-access.ts" },
  telemetrySourceTarget: { by: "resolver", registeredIn: "core/telemetry-backend/src/notification-access.ts" },
  updatesTarget: { by: "resolver", registeredIn: "core/updates-backend/src/notification-access.ts" },
  incidentTarget: { by: "parents", parent: "catalog.system" },
  maintenanceTarget: { by: "parents", parent: "catalog.system" },
  healthCheckTarget: { by: "parents", parent: "catalog.system" },
};

async function definedTargets(): Promise<string[]> {
  const names: string[] = [];
  for (const pattern of ["core/*/src/**/*.ts", "plugins/*/src/**/*.ts"]) {
    for await (const file of new Glob(pattern).scan(".")) {
      if (file.endsWith(".test.ts") || file.includes("/generated/")) continue;
      const text = await Bun.file(file).text();
      for (const match of text.matchAll(/export const (\w+) = defineNotificationTarget\(/g)) {
        if (match[1]) names.push(match[1]);
      }
    }
  }
  return names.toSorted();
}

describe("notification target governance (team channel read check)", () => {
  it("every notification target is governed by a resolver or by parent edges", async () => {
    expect(await definedTargets()).toEqual(Object.keys(GOVERNANCE).toSorted());
  });

  it("every resolver-governed target is named by its resolver registration", async () => {
    for (const [name, rule] of Object.entries(GOVERNANCE)) {
      if (rule.by !== "resolver") continue;
      const text = await Bun.file(rule.registeredIn).text();
      expect({ name, named: text.includes(`${name}.id`) }).toEqual({
        name,
        named: true,
      });
    }
  });
});
