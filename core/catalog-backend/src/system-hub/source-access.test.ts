import { describe, expect, it } from "bun:test";
import { access } from "@checkstack/common";
import type { CatalogAccessAuth } from "@checkstack/catalog-common";
import { resolveSourceAccess } from "./source-access";

const rule = access("dependency", "read", "Read dependencies", {
  pluginId: "dependency",
});

const QUALIFIED = "dependency.dependency.read";

function fakeAuth({
  anonymousRules = [],
  publicIds = ["sys-1"],
  grantedIds = [],
  throws = false,
}: {
  anonymousRules?: string[];
  publicIds?: string[];
  grantedIds?: string[];
  throws?: boolean;
} = {}): CatalogAccessAuth & { calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    calls,
    getAnonymousAccessRules: async () => {
      if (throws) throw new Error("auth down");
      return anonymousRules;
    },
    filterPublicObjectIds: async ({ objectIds }) =>
      objectIds.filter((id) => publicIds.includes(id)),
    listAccessibleObjectIds: async (params) => {
      calls.push(params);
      if (throws) throw new Error("auth down");
      if (params.hasGlobalAccess) return params.objectIds;
      return params.objectIds.filter((id) => grantedIds.includes(id));
    },
  };
}

describe("resolveSourceAccess", () => {
  describe("system-scoped sources (parentScope semantics)", () => {
    it("is readable for every principal: system read is enforced by the procedure", async () => {
      for (const user of [
        undefined,
        { type: "service" as const },
        { type: "user" as const, id: "u1", accessRules: [] },
      ]) {
        expect(
          await resolveSourceAccess({
            access: { kind: "system" },
            user,
            auth: fakeAuth({ throws: true }),
            systemId: "sys-1",
          }),
        ).toBe(true);
      }
    });
  });

  describe("rule-gated sources (idParam: systemId semantics)", () => {
    const gate = { kind: "rule" as const, rule };

    it("global-rule holder: allowed", async () => {
      const auth = fakeAuth();
      expect(
        await resolveSourceAccess({
          access: gate,
          user: { type: "user", id: "u1", accessRules: [QUALIFIED] },
          auth,
          systemId: "sys-1",
        }),
      ).toBe(true);
      expect(auth.calls[0]).toMatchObject({
        objectType: "dependency.dependency",
        objectIds: ["sys-1"],
        action: "read",
        hasGlobalAccess: true,
      });
    });

    it("team-grant holder without the global rule: allowed for the granted system only", async () => {
      const auth = fakeAuth({ grantedIds: ["sys-1"] });
      const user = { type: "user" as const, id: "u1", accessRules: [] };
      expect(
        await resolveSourceAccess({ access: gate, user, auth, systemId: "sys-1" }),
      ).toBe(true);
      expect(
        await resolveSourceAccess({ access: gate, user, auth, systemId: "sys-2" }),
      ).toBe(false);
    });

    it("application principals are checked like users", async () => {
      expect(
        await resolveSourceAccess({
          access: gate,
          user: { type: "application", id: "app", accessRules: [] },
          auth: fakeAuth(),
          systemId: "sys-1",
        }),
      ).toBe(false);
    });

    it("neither rule nor grant: denied", async () => {
      expect(
        await resolveSourceAccess({
          access: gate,
          user: { type: "user", id: "u1", accessRules: ["catalog.system.read"] },
          auth: fakeAuth(),
          systemId: "sys-1",
        }),
      ).toBe(false);
    });

    it("service: trusted", async () => {
      expect(
        await resolveSourceAccess({
          access: gate,
          user: { type: "service" },
          auth: fakeAuth({ throws: true }),
          systemId: "sys-1",
        }),
      ).toBe(true);
    });

    it("anonymous: needs the rule in the anonymous role AND a non-private system", async () => {
      expect(
        await resolveSourceAccess({
          access: gate,
          user: undefined,
          auth: fakeAuth({ anonymousRules: [QUALIFIED] }),
          systemId: "sys-1",
        }),
      ).toBe(true);
      expect(
        await resolveSourceAccess({
          access: gate,
          user: undefined,
          auth: fakeAuth({ anonymousRules: [QUALIFIED], publicIds: [] }),
          systemId: "sys-1",
        }),
      ).toBe(false);
      expect(
        await resolveSourceAccess({
          access: gate,
          user: undefined,
          auth: fakeAuth({ anonymousRules: [] }),
          systemId: "sys-1",
        }),
      ).toBe(false);
    });

    it("fails closed when the auth service errors", async () => {
      expect(
        await resolveSourceAccess({
          access: gate,
          user: { type: "user", id: "u1", accessRules: [QUALIFIED] },
          auth: fakeAuth({ throws: true }),
          systemId: "sys-1",
        }),
      ).toBe(false);
    });
  });
});
