import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { aggregateApplicationUsage, createApplicationUsageRegistry } from "./application-usage";

const access = {
  pluginMetadata: { pluginId: "automation" },
  rule: { qualifiedId: "automation.automation.read", resource: "automation", level: "read" as const },
};

describe("aggregateApplicationUsage", () => {
  it("names only what the caller may read, and never takes a failure for unused", async () => {
    const usage = await aggregateApplicationUsage({
      applicationId: "app",
      filterReadableIds: async () => new Set(["a"]),
      contributors: [
        {
          id: "automation",
          label: "Automation",
          access,
          listUses: async () => [
            { objectId: "a", objectName: "Mine" },
            { objectId: "b", objectName: "Theirs" },
          ],
        },
        {
          id: "other",
          label: "Other",
          access,
          listUses: async () => {
            throw new Error("down");
          },
        },
      ],
    });
    expect(usage).toEqual({
      uses: [{ kindLabel: "Automation", name: "Mine" }],
      hiddenCount: 1,
      complete: false,
    });
  });
});

describe("the application usage registry", () => {
  it("forgets the sources of an uninstalled plugin", () => {
    const registry = createApplicationUsageRegistry();
    registry.register({
      owner: { pluginId: "gone" },
      contributor: { id: "gone", label: "Gone", access, listUses: async () => [] },
    });
    unregisterAllRegistriesByOwner({ pluginId: "gone" });
    expect(registry.list()).toEqual([]);
  });
});
