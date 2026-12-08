import { describe, expect, it } from "bun:test";
import { qualifyAccessRuleId } from "@checkstack/common";
import {
  incidentAccess,
  incidentResourceTypes,
  pluginMetadata,
} from "@checkstack/incident-common";
import { canReadIncidentById } from "./reference-access";

const READ = qualifyAccessRuleId(pluginMetadata, incidentAccess.incident.read);

function fakeAuth({
  anonymousRules = [],
  publicIds = [],
  grantedIds = [],
  throws = false,
}: {
  anonymousRules?: string[];
  publicIds?: string[];
  grantedIds?: string[];
  throws?: boolean;
} = {}) {
  const calls: Array<Record<string, unknown>> = [];
  return {
    calls,
    getAnonymousAccessRules: async () => {
      if (throws) throw new Error("auth down");
      return anonymousRules;
    },
    filterPublicObjectIds: async ({ objectIds }: { objectIds: string[] }) =>
      objectIds.filter((id) => publicIds.includes(id)),
    listAccessibleObjectIds: async (params: {
      objectIds: string[];
      hasGlobalAccess?: boolean;
      objectType: string;
    }) => {
      calls.push(params);
      if (throws) throw new Error("auth down");
      // Global readers see everything that is not team-private; the fake
      // treats `grantedIds` as the non-private set for global readers too.
      if (params.hasGlobalAccess) {
        return params.objectIds.filter(
          (id) => grantedIds.includes(id) || publicIds.includes(id),
        );
      }
      return params.objectIds.filter((id) => grantedIds.includes(id));
    },
  };
}

describe("canReadIncidentById (incident.get by INC reference)", () => {
  it("service callers are trusted", async () => {
    expect(
      await canReadIncidentById({
        user: { type: "service", pluginId: "x" } as never,
        auth: fakeAuth({ throws: true }) as never,
        incidentId: "i1",
      }),
    ).toBe(true);
  });

  it("global-rule holder: allowed for a visible incident, with hasGlobalAccess", async () => {
    const auth = fakeAuth({ publicIds: ["i1"] });
    expect(
      await canReadIncidentById({
        user: { type: "user", id: "u1", accessRules: [READ] } as never,
        auth: auth as never,
        incidentId: "i1",
      }),
    ).toBe(true);
    expect(auth.calls[0]).toMatchObject({
      objectType: incidentResourceTypes.incident,
      objectIds: ["i1"],
      action: "read",
      hasGlobalAccess: true,
    });
  });

  it("global-rule holder: denied for a team-private incident they are not a member of", async () => {
    expect(
      await canReadIncidentById({
        user: { type: "user", id: "u1", accessRules: [READ] } as never,
        auth: fakeAuth() as never,
        incidentId: "i1",
      }),
    ).toBe(false);
  });

  it("team-grant holder: allowed via the grant", async () => {
    const auth = fakeAuth({ grantedIds: ["i1"] });
    expect(
      await canReadIncidentById({
        user: { type: "user", id: "u1", accessRules: [] } as never,
        auth: auth as never,
        incidentId: "i1",
      }),
    ).toBe(true);
    expect(auth.calls[0]).toMatchObject({ hasGlobalAccess: false });
  });

  it("user with neither rule nor grant: denied", async () => {
    expect(
      await canReadIncidentById({
        user: { type: "user", id: "u1", accessRules: [] } as never,
        auth: fakeAuth() as never,
        incidentId: "i1",
      }),
    ).toBe(false);
  });

  it("anonymous: needs the anonymous read rule AND a non-private incident", async () => {
    expect(
      await canReadIncidentById({
        user: undefined,
        auth: fakeAuth({ anonymousRules: [READ], publicIds: ["i1"] }) as never,
        incidentId: "i1",
      }),
    ).toBe(true);
    expect(
      await canReadIncidentById({
        user: undefined,
        auth: fakeAuth({ anonymousRules: [], publicIds: ["i1"] }) as never,
        incidentId: "i1",
      }),
    ).toBe(false);
    expect(
      await canReadIncidentById({
        user: undefined,
        auth: fakeAuth({ anonymousRules: [READ] }) as never,
        incidentId: "i1",
      }),
    ).toBe(false);
  });

  it("fails closed when the auth service errors", async () => {
    expect(
      await canReadIncidentById({
        user: { type: "user", id: "u1", accessRules: [READ] } as never,
        auth: fakeAuth({ throws: true }) as never,
        incidentId: "i1",
      }),
    ).toBe(false);
    expect(
      await canReadIncidentById({
        user: undefined,
        auth: fakeAuth({ throws: true }) as never,
        incidentId: "i1",
      }),
    ).toBe(false);
  });
});
