import { describe, expect, it } from "bun:test";
import { createTestPlugin } from "@checkstack/test-utils-backend";
import plugin from "./index";
import { createWebexActions } from "./automations";

describe("permissions of the Webex actions", () => {
  it("registers every permission an action needs, so a role can grant it", async () => {
    const t = createTestPlugin({ plugin });
    await t.init();
    const registered = t.accessRules.map((rule) => rule.qualifiedId);
    const required = createWebexActions().flatMap((action) =>
      (action.requiredAccessRules ?? []).map((rule) =>
        typeof rule === "string" ? rule : rule.qualifiedId,
      ),
    );
    expect(required.length).toBeGreaterThan(0);
    for (const rule of required) expect(registered).toContain(rule);
  });
});
