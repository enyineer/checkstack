import { describe, expect, it } from "bun:test";
import {
  defineResource,
  defineSettingsPage,
  type Gate,
  type ProcedureWithMeta, testPluginMetadata } from "@checkstack/common";
import { auditManageCapabilities } from "./manage-capability-audit";
import type { FrontendPlugin } from "./plugin";

// The team-scopable set the backend would derive from its contracts. `group` is
// deliberately absent (a global-only, non-team-scoped resource).
const TEAM_SCOPABLE = new Set<string>(["catalog.system", "incident.incident"]);

const levels = {
  read: { description: "read" },
  manage: { description: "manage" },
};
const system = defineResource({
  plugin: { pluginId: "catalog" },
  id: "system",
  label: "System",
  labelPlural: "Systems",
  levels,
}).rules;
const group = defineResource({
  plugin: { pluginId: "catalog" },
  id: "group",
  label: "Group",
  labelPlural: "Groups",
  levels,
}).rules;

/** A write procedure the backend scopes by team (`type` mode). */
const teamScopedWrite: ProcedureWithMeta = {
  "~orpc": {
    meta: {
      userType: "authenticated",
      operationType: "mutation",
      access: [system.manage],
      instanceAccess: { by: "type" },
    },
  },
};

function plugin({ gate }: { gate: Gate }): FrontendPlugin {
  return {
    metadata: testPluginMetadata({ pluginId: "catalog" }),
    routes: [
      {
        route: {
          id: "catalog.r",
          pluginId: "catalog",
          path: "/x",
          params: [],
          fullPath: "/catalog/x",
        },
        element: null,
        gate,
      },
    ],
  };
}

function audit(gate: Gate) {
  return auditManageCapabilities({
    teamScopableTypes: TEAM_SCOPABLE,
    plugins: [plugin({ gate })],
  });
}

describe("auditManageCapabilities", () => {
  it("passes a manage route whose gate derives its team capability from a procedure", () => {
    expect(audit({ procedure: teamScopedWrite })).toEqual([]);
    expect(
      audit({
        any: [{ anyRule: [system.manage] }, { procedure: teamScopedWrite }],
      }),
    ).toEqual([]);
  });

  it("flags a manage rule on a team-scopable type with no procedure clause", () => {
    const gaps = audit({ anyRule: [system.manage] });
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({
      pluginId: "catalog",
      routePath: "/catalog/x",
      type: "catalog.system",
      rule: "catalog.system.manage",
    });
  });

  it("does NOT flag a manage rule on a global-only (non-team-scoped) type", () => {
    expect(audit({ anyRule: [group.manage] })).toEqual([]);
  });

  it("does NOT flag a read rule", () => {
    expect(audit({ anyRule: [system.read] })).toEqual([]);
  });

  it("audits the routes synthesized from a settings page", () => {
    const page = defineSettingsPage({
      pluginId: "catalog",
      id: "systems-admin",
      group: "organization",
      label: "Systems admin",
      description: "d",
      icon: "Settings",
      sections: [
        { id: "main", label: "Main", gate: { anyRule: [system.manage] } },
      ],
    });
    const gaps = auditManageCapabilities({
      teamScopableTypes: TEAM_SCOPABLE,
      plugins: [
        {
          metadata: testPluginMetadata({ pluginId: "catalog" }),
          settings: {
            pages: [
              { descriptor: page, load: async () => ({ default: () => null }) },
            ],
          },
        },
      ],
    });
    expect(gaps.map((gap) => gap.routePath).toSorted()).toEqual([
      "/settings/systems-admin",
      "/settings/systems-admin/:section",
    ]);
  });
});
