import {
  defineNotificationStrategy,
  markdownMessageFormat,
  type NotificationStrategy,
} from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { Versioned } from "@checkstack/common";

import { createNotificationStrategyRegistry } from "./strategy-registry";

function createStrategy(
  id: string,
  label: string,
  extra: {
    access?: NotificationStrategy["access"];
    dispose?: NotificationStrategy["dispose"];
  } = {},
) {
  const strategy: NotificationStrategy = {
    id,
    label,
    description: `Test strategy ${id}`,
    messageFormat: markdownMessageFormat,
    contactResolution: { type: "auth-email" },
    config: new Versioned({ version: 1, schema: z.object({}) }),
    send: async () => ({ ok: true }),
    ...extra,
  };
  return defineNotificationStrategy(strategy);
}

const plugin = (pluginId: string) => ({ pluginId });

describe("createNotificationStrategyRegistry", () => {
  it("derives accessRuleId from the emitted access rule (no id drift)", () => {
    const registry = createNotificationStrategyRegistry();
    registry
      .forPlugin({ plugin: plugin("email") })
      .register({ strategy: createStrategy("smtp", "SMTP Email") });

    const [strategy] = registry.getStrategies();
    const [emitted] = registry.getNewAccessRules();

    expect(strategy?.accessRuleId).toBe("email.strategy.smtp.manage");
    expect(emitted?.accessRule.id).toBe(strategy?.accessRuleId ?? "");
    expect(emitted?.ownerPluginId).toBe("email");
  });

  it("emits qualified, plugin-prefixed manage rules per owner plugin", () => {
    const registry = createNotificationStrategyRegistry();
    const email = registry.forPlugin({ plugin: plugin("email") });
    email.register({ strategy: createStrategy("smtp", "SMTP Email") });
    email.register({ strategy: createStrategy("sms", "SMS") });

    const rules = registry.getNewAccessRules().map((r) => r.accessRule);
    expect(rules.map((r) => r.id)).toEqual([
      "email.strategy.smtp.manage",
      "email.strategy.sms.manage",
    ]);
    expect(rules.every((r) => r.pluginId === "email")).toBe(true);
  });

  it("registers only for the plugin the handle is bound to", () => {
    const registry = createNotificationStrategyRegistry();
    registry
      .forPlugin({ plugin: plugin("email") })
      .register({ strategy: createStrategy("smtp", "SMTP Email") });
    expect(registry.getStrategy({ qualifiedId: "email.smtp" })?.ownerPluginId).toBe("email");
    expect(registry.getStrategy({ qualifiedId: "smtp" })).toBeUndefined();
  });

  it("getStrategiesForUser matches exact grants and the admin wildcard", () => {
    const registry = createNotificationStrategyRegistry();
    const email = registry.forPlugin({ plugin: plugin("email") });
    email.register({ strategy: createStrategy("smtp", "SMTP Email") });
    email.register({ strategy: createStrategy("sms", "SMS") });

    const byId = (rules: Set<string>) =>
      new Set(
        registry
          .getStrategiesForUser({ accessRules: rules })
          .map((s) => s.qualifiedId),
      );

    expect(byId(new Set(["*"]))).toEqual(
      new Set(["email.smtp", "email.sms"]),
    );
    expect(byId(new Set(["email.strategy.smtp.manage"]))).toEqual(
      new Set(["email.smtp"]),
    );
    expect(byId(new Set(["email.strategy.smtp.use"]))).toEqual(new Set());
    expect(byId(new Set())).toEqual(new Set());
  });

  it("an unrestricted strategy has no access rule and every person may use it", () => {
    const registry = createNotificationStrategyRegistry();
    registry.forPlugin({ plugin: plugin("email") }).register({
      strategy: createStrategy("open", "Open", { access: { unrestricted: true } }),
    });
    expect(registry.getNewAccessRules()).toEqual([]);
    expect(registry.getStrategy({ qualifiedId: "email.open" })?.accessRuleId).toBeUndefined();
    expect(
      registry
        .getStrategiesForUser({ accessRules: new Set() })
        .map((s) => s.qualifiedId),
    ).toEqual(["email.open"]);
  });

  it("uses the access description the strategy declares", () => {
    const registry = createNotificationStrategyRegistry();
    registry.forPlugin({ plugin: plugin("email") }).register({
      strategy: createStrategy("smtp", "SMTP", {
        access: { description: "Receive alerts by email" },
      }),
    });
    expect(registry.getNewAccessRules()[0]?.accessRule.description).toBe(
      "Receive alerts by email",
    );
  });

  it("throws on a duplicate strategy id of the same plugin, naming it", () => {
    const registry = createNotificationStrategyRegistry();
    const email = registry.forPlugin({ plugin: plugin("email") });
    email.register({ strategy: createStrategy("smtp", "SMTP Email") });
    expect(() =>
      email.register({ strategy: createStrategy("smtp", "SMTP again") }),
    ).toThrow("email.smtp");
    expect(registry.getStrategies()).toHaveLength(1);
    expect(registry.getNewAccessRules()).toHaveLength(1);
  });

  it("removes an uninstalled plugin's strategies AND their access rules", () => {
    const registry = createNotificationStrategyRegistry();
    registry
      .forPlugin({ plugin: plugin("email") })
      .register({ strategy: createStrategy("smtp", "SMTP Email") });
    registry
      .forPlugin({ plugin: plugin("webhook") })
      .register({ strategy: createStrategy("hook", "Webhook") });

    unregisterAllRegistriesByOwner({ pluginId: "email" });

    expect(registry.getStrategy({ qualifiedId: "email.smtp" })).toBeUndefined();
    expect(registry.getStrategies().map((s) => s.qualifiedId)).toEqual([
      "webhook.hook",
    ]);
    expect(registry.getNewAccessRules().map((r) => r.accessRule.id)).toEqual([
      "webhook.strategy.hook.manage",
    ]);
    expect(
      registry
        .getStrategiesForUser({ accessRules: new Set(["*"]) })
        .map((s) => s.qualifiedId),
    ).toEqual(["webhook.hook"]);
  });

  it("disposes a strategy when its plugin is uninstalled, and reports a failing dispose", async () => {
    const disposed: string[] = [];
    const failures: string[] = [];
    const registry = createNotificationStrategyRegistry({
      onDisposeError: ({ qualifiedId }) => failures.push(qualifiedId),
    });
    registry.forPlugin({ plugin: plugin("email") }).register({
      strategy: createStrategy("smtp", "SMTP", {
        dispose: () => {
          disposed.push("smtp");
        },
      }),
    });
    registry.forPlugin({ plugin: plugin("email") }).register({
      strategy: createStrategy("bad", "Bad", {
        dispose: async () => {
          throw new Error("pool stuck");
        },
      }),
    });
    unregisterAllRegistriesByOwner({ pluginId: "email" });
    await Promise.resolve();
    await Promise.resolve();
    expect(disposed).toEqual(["smtp"]);
    expect(failures).toEqual(["email.bad"]);
    expect(registry.getStrategies()).toEqual([]);
  });
});
