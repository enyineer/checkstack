import { describe, expect, it } from "bun:test";
import {
  defineResource,
  defineSettingsPage,
  settingsRoutes,
  type Gate,
  type ProcedureWithMeta,
  type SettingsGroup, testPluginMetadata } from "@checkstack/common";
import type { FrontendPlugin } from "./plugin";
import { auditSettingsTreeRoutes } from "./settings-tree-audit";

const stream = defineResource({
  plugin: { pluginId: "logs" },
  id: "stream",
  label: "Stream",
  labelPlural: "Streams",
  levels: {
    read: { description: "read" },
    manage: { description: "manage" },
  },
}).rules;

const createStream: ProcedureWithMeta = {
  "~orpc": {
    meta: {
      userType: "authenticated",
      operationType: "mutation",
      access: [stream.manage],
      instanceAccess: { by: "create" },
    },
  },
};

const load = () => Promise.resolve({ default: () => null });

/**
 * A settings page (gated on the write procedure) and a detail route of the
 * same plugin placed under it, gated on `detailGate`.
 */
function plugins({
  group,
  detailGate,
}: {
  group: SettingsGroup;
  detailGate: Gate;
}): FrontendPlugin[] {
  const descriptor = defineSettingsPage({
    pluginId: "logs",
    id: "logs",
    group,
    label: "Logs",
    description: "d",
    icon: "Logs",
    sections: [{ id: "list", label: "List", gate: { procedure: createStream } }],
  });
  const pageRouteId = settingsRoutes(descriptor).page.id;
  return [
    {
      metadata: testPluginMetadata({ pluginId: "logs" }),
      settings: { pages: [{ descriptor, load }] },
      routes: [
        {
          route: {
            id: "logs.detail",
            pluginId: "logs",
            path: "/streams/:streamId",
            params: ["streamId"],
            fullPath: "/logs/streams/:streamId",
            ia: { parentRoute: pageRouteId, label: "Stream" },
          },
          element: null,
          gate: detailGate,
        },
      ],
    },
  ];
}

describe("auditSettingsTreeRoutes", () => {
  it("flags a read-gated route placed under an Organization settings page", () => {
    const gaps = auditSettingsTreeRoutes({
      plugins: plugins({
        group: "organization",
        detailGate: {
          any: [{ anyRule: [stream.read] }, { procedure: createStream }],
        },
      }),
    });
    expect(gaps.map((gap) => gap.routeId)).toEqual(["logs.detail"]);
    expect(gaps[0]?.message).toContain("logs.stream.read");
    expect(gaps[0]?.message).toContain("settings.organization");
  });

  it("flags a signed-in route placed under a Platform settings page", () => {
    const gaps = auditSettingsTreeRoutes({
      plugins: plugins({ group: "platform", detailGate: { signedIn: true } }),
    });
    expect(gaps.map((gap) => gap.routeId)).toEqual(["logs.detail"]);
  });

  it("passes when every route under the page is gated on a change", () => {
    expect(
      auditSettingsTreeRoutes({
        plugins: plugins({
          group: "organization",
          detailGate: { procedure: createStream },
        }),
      }),
    ).toEqual([]);
  });

  it("leaves Personal settings alone", () => {
    expect(
      auditSettingsTreeRoutes({
        plugins: plugins({ group: "personal", detailGate: { signedIn: true } }),
      }),
    ).toEqual([]);
  });
});
