import { describe, expect, it } from "bun:test";
import { defineAccessRule } from "@checkstack/common";
import type { CatalogAccessAuth } from "@checkstack/catalog-common";
import { resolveSourceAccess } from "./source-access";

const rule = defineAccessRule({ pluginId: "dependency" }, { resource: "dependency", level: "read", description: "Read dependencies" });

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
  describe("delegated sources", () => {
    it("reads nothing through the hub, so nothing is gated", async () => {
      expect(
        await resolveSourceAccess({
          access: { kind: "delegated" },
          user: undefined,
          auth: fakeAuth({ throws: true }),
          systemId: "sys-1",
        }),
      ).toBe(true);
    });
  });

  describe("system-scoped sources (feature rule OR team grant on the system)", () => {
    const featureRule = defineAccessRule({ pluginId: "incident" }, { resource: "incident", level: "read", description: "Read incidents" });
    const FEATURE = "incident.incident.read";
    const gate = { kind: "system" as const, rule: featureRule };

    it("holder of the feature rule: allowed", async () => {
      expect(
        await resolveSourceAccess({
          access: gate,
          user: { type: "user", id: "u1", accessRules: [FEATURE] },
          auth: fakeAuth(),
          systemId: "sys-1",
        }),
      ).toBe(true);
    });

    it("wildcard holder: allowed", async () => {
      expect(
        await resolveSourceAccess({
          access: gate,
          user: { type: "user", id: "u1", accessRules: ["*"] },
          auth: fakeAuth(),
          systemId: "sys-1",
        }),
      ).toBe(true);
    });

    it("system read without the feature rule and without a team grant: denied (the bypass)", async () => {
      expect(
        await resolveSourceAccess({
          access: gate,
          user: {
            type: "user",
            id: "u1",
            accessRules: ["catalog.system.read"],
          },
          auth: fakeAuth(),
          systemId: "sys-1",
        }),
      ).toBe(false);
    });

    it("team grant on the system without the feature rule: allowed for that system only", async () => {
      const auth = fakeAuth({ grantedIds: ["sys-1"] });
      const user = { type: "user" as const, id: "u1", accessRules: [] };
      expect(
        await resolveSourceAccess({ access: gate, user, auth, systemId: "sys-1" }),
      ).toBe(true);
      expect(
        await resolveSourceAccess({ access: gate, user, auth, systemId: "sys-2" }),
      ).toBe(false);
      // The grant is asked about the SYSTEM type, never as a global holder.
      expect(auth.calls[0]).toMatchObject({
        objectType: "catalog.system",
        action: "read",
        hasGlobalAccess: false,
      });
    });

    it("anonymous: needs the feature rule in the anonymous role", async () => {
      expect(
        await resolveSourceAccess({
          access: gate,
          user: undefined,
          auth: fakeAuth({ anonymousRules: [FEATURE] }),
          systemId: "sys-1",
        }),
      ).toBe(true);
      expect(
        await resolveSourceAccess({
          access: gate,
          user: undefined,
          auth: fakeAuth({ anonymousRules: ["catalog.system.read"] }),
          systemId: "sys-1",
        }),
      ).toBe(false);
    });

    it("service: trusted; auth errors fail closed", async () => {
      expect(
        await resolveSourceAccess({
          access: gate,
          user: { type: "service" },
          auth: fakeAuth({ throws: true }),
          systemId: "sys-1",
        }),
      ).toBe(true);
      expect(
        await resolveSourceAccess({
          access: gate,
          user: { type: "user", id: "u1", accessRules: [] },
          auth: fakeAuth({ throws: true }),
          systemId: "sys-1",
        }),
      ).toBe(false);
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
