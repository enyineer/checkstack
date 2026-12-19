import { describe, expect, it, mock } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { createGuestPrincipal, type SystemAccessResolver } from "@checkstack/triage-backend-api";
import { issueScopeSystemIds } from "./issue-scope";

/**
 * Behavioural drift guard of the handler-enforced half of `triage.getIssues`
 * (`.claude/rules/rlac.md`): which systems each kind of caller may see issues
 * for. Mirrors the contract's `parentRecord` on `catalog.system`.
 */

const readable = new Set(["s1", "s2", "s3"]);

function resolverGranting(granted: string[]) {
  const accessibleSystemIds = mock<SystemAccessResolver["accessibleSystemIds"]>(
    async ({ systemIds }) => systemIds.filter((id) => granted.includes(id)),
  );
  return { resolver: { accessibleSystemIds }, accessibleSystemIds };
}

const user = (accessRules: string[]): AuthUser => ({
  type: "user",
  id: "u1",
  accessRules,
});

describe("issueScopeSystemIds", () => {
  it("a global issues-rule holder sees every readable system, without a team lookup", async () => {
    const { resolver, accessibleSystemIds } = resolverGranting([]);
    const scope = await issueScopeSystemIds({
      principal: user(["triage.issues.read"]),
      readable,
      candidateIds: [],
      resolver,
    });
    expect(scope).toEqual({ systemIds: readable, teamScoped: false, enumerated: false });
    expect(accessibleSystemIds).not.toHaveBeenCalled();
  });

  it("a team-grant holder without the rule sees only the systems its team grants cover", async () => {
    const { resolver, accessibleSystemIds } = resolverGranting(["s2"]);
    const scope = await issueScopeSystemIds({
      principal: user([]),
      readable,
      candidateIds: [],
      resolver,
    });
    expect([...(scope.systemIds ?? [])]).toEqual(["s2"]);
    expect(scope).toMatchObject({ teamScoped: true, enumerated: true });
    expect(accessibleSystemIds.mock.calls[0]?.[0]).toMatchObject({
      resourceType: "catalog.system",
      action: "read",
      hasGlobalAccess: false,
    });
  });

  it("a global catalog reader without the issues rule still sees only team-granted systems", async () => {
    const { resolver } = resolverGranting(["s3"]);
    const scope = await issueScopeSystemIds({
      principal: user(["catalog.system.read"]),
      readable,
      candidateIds: [],
      resolver,
    });
    expect([...(scope.systemIds ?? [])]).toEqual(["s3"]);
  });

  it("a caller with neither the rule nor a grant sees no system", async () => {
    const { resolver } = resolverGranting([]);
    const scope = await issueScopeSystemIds({
      principal: user([]),
      readable,
      candidateIds: [],
      resolver,
    });
    expect(scope.systemIds?.size).toBe(0);
  });

  it("checks the candidate systems when no directory can enumerate readable ones", async () => {
    const { resolver } = resolverGranting(["s1"]);
    const scope = await issueScopeSystemIds({
      principal: user([]),
      readable: null,
      candidateIds: ["s1", "s9"],
      resolver,
    });
    expect([...(scope.systemIds ?? [])]).toEqual(["s1"]);
    expect(scope.enumerated).toBe(false);
  });

  it("a service is trusted and a guest without the rule sees nothing", async () => {
    const { resolver, accessibleSystemIds } = resolverGranting(["s1"]);
    const service = await issueScopeSystemIds({
      principal: { type: "service", pluginId: "catalog" },
      readable,
      candidateIds: [],
      resolver,
    });
    expect(service.systemIds).toBe(readable);
    const guest = await issueScopeSystemIds({
      principal: createGuestPrincipal({ accessRules: [] }),
      readable,
      candidateIds: [],
      resolver,
    });
    expect(guest.systemIds?.size).toBe(0);
    expect(accessibleSystemIds).not.toHaveBeenCalled();
  });

  it("a guest holding the rule (Anonymous role) sees the readable systems", async () => {
    const { resolver } = resolverGranting([]);
    const guest = await issueScopeSystemIds({
      principal: createGuestPrincipal({ accessRules: ["triage.issues.read"] }),
      readable,
      candidateIds: [],
      resolver,
    });
    expect(guest.systemIds).toBe(readable);
  });
});
