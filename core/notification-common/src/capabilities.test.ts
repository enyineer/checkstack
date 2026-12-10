import { describe, expect, test } from "bun:test";
import { qualifyAccessRuleId, validateCapabilityRegistry, flattenAccessRules } from "@checkstack/common";
import { notificationAccess } from "./access";
import { notificationCapabilities } from "./capabilities";

const all = Object.values(notificationCapabilities);

describe("notification capabilities", () => {
  test("the registry validates with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: all })).toEqual([]);
  });

  test("every access rule is claimed by exactly one capability", () => {
    const claimed = all.flatMap((c) => c.ruleIds);
    const declared = flattenAccessRules(notificationAccess).map((rule) =>
      qualifyAccessRuleId({ pluginId: "notification" }, rule),
    );
    expect([...claimed].toSorted()).toEqual([...declared].toSorted());
  });

  test("nothing here is public-safe and a platform plugin requires no domain capability", () => {
    for (const capability of all) {
      expect(capability.publicSafe).toBe(false);
      for (const required of capability.requires) {
        expect(required.startsWith("notification.")).toBe(true);
      }
    }
  });
});

describe("notification send rule", () => {
  test("is a clean operate rule on the notification noun, implied by manage", async () => {
    const { notificationAccess } = await import("./access");
    const { isRuleGranted } = await import("@checkstack/common");
    expect(notificationAccess.send.resource).toBe("notification");
    expect(notificationAccess.send.level).toBe("operate");
    expect(
      isRuleGranted({
        granted: ["notification.notification.manage"],
        rule: "notification.notification.operate",
      }),
    ).toBe(true);
    // The old verb-in-resource id no longer matches anything.
    expect(
      isRuleGranted({
        granted: ["notification.notification.send.manage"],
        rule: "notification.notification.operate",
      }),
    ).toBe(false);
  });

  test("send stays off the Responder and Editor presets (admin level)", () => {
    expect(notificationCapabilities.send.level).toBe("admin");
    expect(notificationCapabilities.manage.requires).toEqual([
      "notification.send",
    ]);
  });
});
