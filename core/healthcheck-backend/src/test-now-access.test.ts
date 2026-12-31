import { describe, expect, it, mock } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { resolveTestNowAccess } from "./test-now-access";

/**
 * Behavioral guard for the handler-enforced part of "Test now" (the contract
 * only gates on SOME health-check manage capability): an edit's stored
 * secrets need manage on THAT check, a system's metadata needs read on THAT
 * system. Pinned for each principal kind.
 */
function authWith(grants: { configuration?: boolean; system?: boolean }) {
  return {
    check: mock(async ({ objectType }: { objectType: string }) => ({
      hasAccess: objectType.startsWith("healthcheck")
        ? (grants.configuration ?? false)
        : (grants.system ?? false),
    })),
  };
}

const globalManager: AuthUser = {
  type: "user",
  id: "u1",
  accessRules: ["healthcheck.healthcheck.manage", "catalog.system.read"],
};
const teamMember: AuthUser = { type: "user", id: "u2", accessRules: [] };
const service: AuthUser = { type: "service", pluginId: "ai" };

describe("resolveTestNowAccess", () => {
  it("a draft with no stored check and no system needs nothing more", async () => {
    const auth = authWith({});
    expect(await resolveTestNowAccess({ auth, user: teamMember })).toEqual({
      allowed: true,
    });
    expect(auth.check).not.toHaveBeenCalled();
  });

  it("a global rule is handed to the platform's decision, which knows private objects", async () => {
    const verdictFor = async (hasPrivate: boolean) => {
      const auth = {
        check: mock(async ({ hasGlobalAccess }: { hasGlobalAccess: boolean }) => ({
          hasAccess: hasGlobalAccess && !hasPrivate,
        })),
      };
      const checks = await Promise.all([
        resolveTestNowAccess({ auth, user: globalManager, existingConfigurationId: "cfg-1" }),
        resolveTestNowAccess({ auth, user: globalManager, systemId: "sys-1" }),
      ]);
      return checks.map((verdict) => verdict.allowed);
    };
    expect(await verdictFor(false)).toEqual([true, true]);
    expect(await verdictFor(true)).toEqual([false, false]);
  });

  it("a team grant on the check and the system allows the test", async () => {
    const auth = authWith({ configuration: true, system: true });
    const verdict = await resolveTestNowAccess({
      auth,
      user: teamMember,
      existingConfigurationId: "cfg-1",
      systemId: "sys-1",
    });
    expect(verdict).toEqual({ allowed: true });
  });

  it("no grant on the stored check denies (its secrets would be used)", async () => {
    const verdict = await resolveTestNowAccess({
      auth: authWith({ configuration: false, system: true }),
      user: teamMember,
      existingConfigurationId: "cfg-1",
    });
    expect(verdict.allowed).toBe(false);
  });

  it("no read on the system denies (its metadata reaches the output)", async () => {
    const verdict = await resolveTestNowAccess({
      auth: authWith({ configuration: true, system: false }),
      user: teamMember,
      systemId: "sys-1",
    });
    expect(verdict.allowed).toBe(false);
  });

  it("services pass; an anonymous caller is denied", async () => {
    const auth = authWith({});
    expect(
      await resolveTestNowAccess({
        auth,
        user: service,
        existingConfigurationId: "cfg-1",
        systemId: "sys-1",
      }),
    ).toEqual({ allowed: true });
    expect((await resolveTestNowAccess({ auth, user: undefined })).allowed).toBe(
      false,
    );
  });

  it("fails closed when the grant lookup errors", async () => {
    const verdict = await resolveTestNowAccess({
      auth: {
        check: mock(async () => {
          throw new Error("auth down");
        }),
      },
      user: teamMember,
      existingConfigurationId: "cfg-1",
    });
    expect(verdict.allowed).toBe(false);
  });
});
