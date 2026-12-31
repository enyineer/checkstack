import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { createFilterAccessibleIds } from "@checkstack/command-backend-api";
import type { ConnectionUsageContributor } from "@checkstack/integration-backend-api";
import { aggregateConnectionUsage, createConnectionUsageRegistry } from "./connection-usage";

const automations: ConnectionUsageContributor = {
  id: "automation",
  label: "Automation",
  access: {
    pluginMetadata: { pluginId: "automation" },
    rule: { qualifiedId: "automation.automation.read", resource: "automation", level: "read" },
  },
  listUses: async () => [
    { objectId: "a2", objectName: "Open a ticket", href: "/automations/a2" },
    { objectId: "a1", objectName: "Escalate" },
  ],
};

type User = Parameters<typeof createFilterAccessibleIds>[0]["user"];

/** `granted`: the automations a team grant opens to the caller. */
function usageFor({
  user,
  granted = [],
  contributors = [automations],
}: {
  user: User;
  granted?: string[];
  contributors?: ConnectionUsageContributor[];
}) {
  return aggregateConnectionUsage({
    contributors,
    connectionId: "c1",
    filterReadableIds: createFilterAccessibleIds({
      user,
      auth: {
        getAnonymousAccessRules: async () => [],
        filterPublicObjectIds: async () => [],
        listAccessibleObjectIds: async ({ objectIds, hasGlobalAccess }) =>
          hasGlobalAccess ? objectIds : objectIds.filter((id) => granted.includes(id)),
      },
    }),
  });
}

const person = (accessRules: string[]): User => ({
  type: "user",
  id: "u1",
  email: "ada@example.com",
  name: "Ada",
  accessRules,
});

describe("what uses a connection", () => {
  it("names everything for a holder of the global rule", async () => {
    const usage = await usageFor({ user: person(["automation.automation.read"]) });
    expect(usage).toEqual({
      uses: [
        { kindLabel: "Automation", name: "Escalate" },
        { kindLabel: "Automation", name: "Open a ticket", href: "/automations/a2" },
      ],
      hiddenCount: 0,
      complete: true,
    });
  });

  it("names only what a team grant opens and counts the rest", async () => {
    const usage = await usageFor({ user: person([]), granted: ["a1"] });
    expect(usage.uses.map((use) => use.name)).toEqual(["Escalate"]);
    expect(usage.hiddenCount).toBe(1);
  });

  it("names nothing for somebody without access, and does not say that it is unused", async () => {
    const usage = await usageFor({ user: person([]) });
    expect(usage).toEqual({ uses: [], hiddenCount: 2, complete: true });
  });

  it("names everything for a service", async () => {
    const usage = await usageFor({ user: { type: "service", pluginId: "integration" } });
    expect(usage.uses).toHaveLength(2);
  });

  it("says that it is incomplete when a plugin cannot answer", async () => {
    const broken: ConnectionUsageContributor = {
      ...automations,
      id: "oncall",
      listUses: async () => {
        throw new Error("down");
      },
    };
    const usage = await usageFor({
      user: person(["automation.automation.read"]),
      contributors: [automations, broken],
    });
    expect(usage.uses).toHaveLength(2);
    expect(usage.complete).toBe(false);
  });

  it("forgets the source of a plugin that is uninstalled", () => {
    const registry = createConnectionUsageRegistry();
    registry.register({ contributor: automations, owner: { pluginId: "automation" } });
    expect(registry.list()).toHaveLength(1);
    unregisterAllRegistriesByOwner({ pluginId: "automation" });
    expect(registry.list()).toEqual([]);
  });

  it("refuses a source that speaks for another plugin", () => {
    const registry = createConnectionUsageRegistry();
    expect(() =>
      registry.register({ contributor: automations, owner: { pluginId: "oncall" } }),
    ).toThrow(/must be "oncall"/);
  });
});
