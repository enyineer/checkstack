import { describe, it, expect } from "bun:test";
import { collectResourceKinds } from "./plugin-manager";

/**
 * Unit tests for collectResourceKinds — the contract scan that powers the teams
 * admin UI's resource-kind list. We fake the minimal `~orpc.meta` shape it reads.
 */

function proc(meta: {
  access?: Array<{
    pluginId: string;
    resource: string;
    resourceLabel?: string;
    resourceLabelPlural?: string;
  }>;
  instanceAccess?: Record<string, unknown>;
}) {
  return { ["~orpc"]: { meta } };
}

describe("collectResourceKinds", () => {
  it("returns nothing for procedures without instanceAccess", () => {
    const contract = {
      list: proc({ access: [{ pluginId: "catalog", resource: "system", resourceLabel: "System", resourceLabelPlural: "Systems" }] }),
    };
    expect(collectResourceKinds([contract])).toEqual([]);
  });

  it("derives the qualified resource type and a humanized label", () => {
    const contract = {
      get: proc({
        access: [{ pluginId: "healthcheck", resource: "configuration", resourceLabel: "Configuration", resourceLabelPlural: "Configurations" }],
        instanceAccess: { by: "id", idParam: "id" },
      }),
    };
    expect(collectResourceKinds([contract])).toEqual([
      {
        resourceType: "healthcheck.configuration",
        label: "Configuration",
        labelPlural: "Configurations",
        pluginId: "healthcheck",
        createCapable: false,
      },
    ]);
  });

  it("marks a type create-capable when any procedure opts into create mode", () => {
    const contract = {
      list: proc({
        access: [{ pluginId: "catalog", resource: "system", resourceLabel: "System", resourceLabelPlural: "Systems" }],
        instanceAccess: { by: "listFilter" },
      }),
      create: proc({
        access: [{ pluginId: "catalog", resource: "system", resourceLabel: "System", resourceLabelPlural: "Systems" }],
        instanceAccess: { by: "create", idField: "id" },
      }),
    };
    const kinds = collectResourceKinds([contract]);
    expect(kinds).toHaveLength(1);
    expect(kinds[0]).toMatchObject({
      resourceType: "catalog.system",
      createCapable: true,
    });
  });

  it("does NOT mark a parent-gated create as create-capable", () => {
    // A parent-gated create (e.g. incident/maintenance "for a system") is
    // authorized via MANAGE on the parent, so it must not surface a per-type
    // create toggle.
    const contract = {
      list: proc({
        access: [{ pluginId: "incident", resource: "incident", resourceLabel: "Incident", resourceLabelPlural: "Incidents" }],
        instanceAccess: { by: "listFilter" },
      }),
      create: proc({
        access: [{ pluginId: "incident", resource: "incident", resourceLabel: "Incident", resourceLabelPlural: "Incidents" }],
        instanceAccess: { by: "create", idField: "id", parent: { type: "catalog.system", idParam: "systemIds" } },
      }),
    };
    const kinds = collectResourceKinds([contract]);
    expect(kinds).toHaveLength(1);
    expect(kinds[0]).toMatchObject({
      resourceType: "incident.incident",
      createCapable: false,
    });
  });

  it("keeps create-capable true when a parent-less create coexists with a parent-gated one", () => {
    // OR across procedures: a type with BOTH a parent-less and a parent-gated
    // create is still create-capable (the parent-less path needs the grant).
    const contract = {
      createStandalone: proc({
        access: [{ pluginId: "healthcheck", resource: "healthcheck", resourceLabel: "Healthcheck", resourceLabelPlural: "Healthchecks" }],
        instanceAccess: { by: "create", idField: "id" },
      }),
      createForParent: proc({
        access: [{ pluginId: "healthcheck", resource: "healthcheck", resourceLabel: "Healthcheck", resourceLabelPlural: "Healthchecks" }],
        instanceAccess: { by: "create", idField: "id", parent: { type: "catalog.system", idParam: "systemId" } },
      }),
    };
    const kinds = collectResourceKinds([contract]);
    expect(kinds[0]).toMatchObject({
      resourceType: "healthcheck.healthcheck",
      createCapable: true,
    });
  });

  it("uses the access rule's declared label and plural", () => {
    const contract = {
      get: proc({
        access: [
          {
            pluginId: "healthcheck",
            resource: "healthcheck",
            resourceLabel: "Health check",
            resourceLabelPlural: "Health checks",
          },
        ],
        instanceAccess: { by: "id", idParam: "id" },
      }),
      list: proc({
        access: [
          {
            pluginId: "dependency",
            resource: "dependency",
            resourceLabel: "Dependency",
            resourceLabelPlural: "Dependencies",
          },
        ],
        instanceAccess: { by: "id", idParam: "id" },
      }),
    };
    const kinds = collectResourceKinds([contract]);
    expect(kinds).toContainEqual(
      expect.objectContaining({
        resourceType: "healthcheck.healthcheck",
        label: "Health check",
        labelPlural: "Health checks",
      }),
    );
    expect(kinds).toContainEqual(
      expect.objectContaining({
        resourceType: "dependency.dependency",
        label: "Dependency",
        labelPlural: "Dependencies",
      }),
    );
  });

  it("dedupes across contracts and sorts by resource type", () => {
    const a = {
      create: proc({
        access: [{ pluginId: "slo", resource: "slo", resourceLabel: "Slo", resourceLabelPlural: "Slos" }],
        instanceAccess: { by: "create" },
      }),
    };
    const b = {
      get: proc({
        access: [{ pluginId: "catalog", resource: "system", resourceLabel: "System", resourceLabelPlural: "Systems" }],
        instanceAccess: { by: "id", idParam: "id" },
      }),
    };
    const kinds = collectResourceKinds([a, b]);
    expect(kinds.map((k) => k.resourceType)).toEqual([
      "catalog.system",
      "slo.slo",
    ]);
  });
  it("ignores rules gated only through a parent or marked global", () => {
    const contract = {
      listForSystem: proc({
        access: [
          { pluginId: "healthcheck", resource: "healthcheck.status", resourceLabel: "Health check", resourceLabelPlural: "Health checks" },
        ],
        instanceAccess: {
          by: "parent",
          type: "catalog.system",
          action: "read",
          idParam: "systemId",
        },
      }),
      settings: proc({
        access: [{ pluginId: "healthcheck", resource: "settings", resourceLabel: "Settings", resourceLabelPlural: "Settingss" }],
        instanceAccess: { by: "global" },
      }),
      get: proc({
        access: [{ pluginId: "healthcheck", resource: "healthcheck", resourceLabel: "Health check", resourceLabelPlural: "Health checks" }],
        instanceAccess: { by: "id", idParam: "id" },
      }),
      statuses: proc({
        access: [
          { pluginId: "healthcheck", resource: "healthcheck.status", resourceLabel: "Health check", resourceLabelPlural: "Health checks" },
        ],
        instanceAccess: { by: "parentRecord", type: "catalog.system", key: "statuses" },
      }),
    };
    expect(collectResourceKinds([contract]).map((k) => k.resourceType)).toEqual([
      "healthcheck.healthcheck",
    ]);
  });
});
