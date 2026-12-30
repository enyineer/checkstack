import { describe, expect, it } from "bun:test";
import { defineResource, type AccessRule } from "@checkstack/common";
import {
  anonymousPrincipal,
  applicationPrincipal,
  createCallContext,
  servicePrincipal,
  teamPrincipal,
  userPrincipal,
  type Principal,
} from "@checkstack/test-utils-backend";
import { gitopsAccess } from "@checkstack/gitops-common";
import {
  filterVisibleEntityIds,
  isProvenanceRowVisible,
  provenanceVisibilitySql,
  resolveProvenanceVisibility,
} from "./provenance-visibility";

/**
 * Behavioral drift guard for the handler-enforced provenance filter (M2): a
 * provenance row is visible only to a caller who can read the managed object,
 * per principal kind. The `accessNote`s on the gitops contract describe exactly
 * this.
 */

const systems = defineResource({
  plugin: { pluginId: "catalog" },
  id: "system",
  label: "System",
  labelPlural: "Systems",
  levels: { read: { description: "View systems" }, manage: { description: "Edit" } },
});
const checks = defineResource({
  plugin: { pluginId: "healthcheck" },
  id: "healthcheck",
  label: "Health check",
  labelPlural: "Health checks",
  levels: { read: { description: "View checks" }, manage: { description: "Edit" } },
});

const readRules = new Map<string, AccessRule>([
  ["System", systems.rules.read],
  ["Healthcheck", checks.rules.read],
]);

const ROWS = [
  { namespace: "checkstack.dev", kind: "System", entityId: "sys-team" },
  { namespace: "checkstack.dev", kind: "System", entityId: "sys-other" },
  { namespace: "checkstack.dev", kind: "Healthcheck", entityId: "hc-1" },
  // A kind that declares no read rule: never visible to a scoped caller.
  { namespace: "checkstack.dev", kind: "Undeclared", entityId: "x-1" },
  // A placeholder of an object that does not exist (conflict / failed create).
  { namespace: "checkstack.dev", kind: "System", entityId: "pending-123" },
];

async function visibleRows({ as }: { as: Principal }) {
  const visibility = await resolveProvenanceVisibility({
    context: createCallContext({ principal: as }),
    readRules,
  });
  return ROWS.filter((row) => isProvenanceRowVisible({ visibility, row })).map(
    (row) => row.entityId,
  );
}

describe("provenance visibility per principal kind", () => {
  it("does not give another namespace's same-named kind our read rule", async () => {
    const visibility = await resolveProvenanceVisibility({
      context: createCallContext({
        principal: userPrincipal({ rules: [systems.rules.read.qualifiedId] }),
      }),
      readRules,
    });
    const row = { kind: "System", entityId: "sys-team" };
    expect(
      isProvenanceRowVisible({ visibility, row: { ...row, namespace: "checkstack.dev" } }),
    ).toBe(true);
    expect(
      isProvenanceRowVisible({ visibility, row: { ...row, namespace: "acme.com" } }),
    ).toBe(false);
  });

  it("a gitops.provider.read holder (the GitOps admin page) sees every row", async () => {
    expect(
      await visibleRows({
        as: userPrincipal({ rules: [gitopsAccess.provider.read.qualifiedId] }),
      }),
    ).toEqual(ROWS.map((row) => row.entityId));
  });

  it("a trusted service sees every row", async () => {
    expect(await visibleRows({ as: servicePrincipal() })).toEqual(
      ROWS.map((row) => row.entityId),
    );
  });

  it("a global read-rule holder sees the objects of the kinds it can read, never placeholders", async () => {
    expect(
      await visibleRows({
        as: userPrincipal({ rules: [systems.rules.read.qualifiedId] }),
      }),
    ).toEqual(["sys-team", "sys-other"]);
    expect(
      await visibleRows({
        as: applicationPrincipal({
          rules: [systems.rules.read.qualifiedId, checks.rules.read.qualifiedId],
        }),
      }),
    ).toEqual(["sys-team", "sys-other", "hc-1"]);
  });

  it("a team-grant holder sees exactly the objects their team can read", async () => {
    expect(
      await visibleRows({
        as: teamPrincipal({
          grants: [{ objectType: "catalog.system", objectId: "sys-team", role: "viewer" }],
        }),
      }),
    ).toEqual(["sys-team"]);
  });

  it("a caller with neither the rule nor a grant sees nothing", async () => {
    expect(await visibleRows({ as: userPrincipal() })).toEqual([]);
    expect(await visibleRows({ as: anonymousPrincipal() })).toEqual([]);
  });

  it("an anonymous caller sees what the anonymous role can read", async () => {
    expect(
      await visibleRows({
        as: anonymousPrincipal({ rules: [checks.rules.read.qualifiedId] }),
      }),
    ).toEqual(["hc-1"]);
  });

  it("filters an event lookup's entity ids the same way", async () => {
    const visibility = await resolveProvenanceVisibility({
      context: createCallContext({
        principal: teamPrincipal({
          grants: [{ objectType: "catalog.system", objectId: "sys-team", role: "viewer" }],
        }),
      }),
      readRules,
      kinds: ["System"],
    });
    expect(
      filterVisibleEntityIds({
        visibility,
        namespace: "checkstack.dev",
        kind: "System",
        entityIds: ["sys-other", "sys-team"],
      }),
    ).toEqual(["sys-team"]);
  });

  it("builds no SQL filter for full visibility and a filter otherwise", async () => {
    expect(provenanceVisibilitySql({ visibility: { mode: "full" } })).toBeUndefined();
    expect(
      provenanceVisibilitySql({
        visibility: { mode: "scoped", byKind: new Map() },
      }),
    ).toBeDefined();
  });
});
