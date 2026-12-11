import { describe, expect, test } from "bun:test";
import type { AuthService, AuthUser } from "@checkstack/backend-api";
import {
  resolveStatusRunFilter,
  resolveStatusRunFilterForCaller,
  statusRunFilterAllows,
} from "./status-run-access";

/**
 * Behavioral drift guard for the public status run reads (`getHistory`,
 * `getRunStats`): runs of team-private systems/configurations the caller
 * cannot read are filtered out; public data is unchanged; services and
 * failures behave as documented in status-run-access.ts.
 */

const user = (accessRules: string[]): AuthUser => ({
  type: "user",
  id: "u1",
  accessRules,
});

interface ListCall {
  objectType: string;
  objectIds: string[];
  hasGlobalAccess: boolean;
}

/**
 * Fake auth: `private` maps an object type to its private ids; the caller has
 * team grants on `granted` ids. Mirrors the relation-tuple evaluation.
 */
const fakeAuth = ({
  privateIds = {},
  granted = [],
  anonymousRules = ["catalog.system.read"],
  calls = [],
  fail = false,
}: {
  privateIds?: Record<string, string[]>;
  granted?: string[];
  anonymousRules?: string[];
  calls?: ListCall[];
  fail?: boolean;
}): AuthService =>
  ({
    getAnonymousAccessRules: async () => anonymousRules,
    listAccessibleObjectIds: async (params: ListCall) => {
      calls.push(params);
      if (fail) throw new Error("auth down");
      const priv = new Set(privateIds[params.objectType] ?? []);
      return params.objectIds.filter((id) =>
        priv.has(id)
          ? granted.includes(id)
          : params.hasGlobalAccess || granted.includes(id),
      );
    },
    filterPublicObjectIds: async (params: {
      objectType: string;
      objectIds: string[];
    }) => {
      if (fail) throw new Error("auth down");
      const priv = new Set(privateIds[params.objectType] ?? []);
      return params.objectIds.filter((id) => !priv.has(id));
    },
  }) as unknown as AuthService;

describe("resolveStatusRunFilter", () => {
  test("unrestricted when everything is readable", () => {
    expect(
      resolveStatusRunFilter({
        candidateSystemIds: ["s1", "s2"],
        readableSystemIds: ["s1", "s2"],
        candidateConfigurationIds: ["c1"],
        readableConfigurationIds: ["c1"],
      }),
    ).toEqual({});
  });

  test("restricts only the dimension with hidden ids", () => {
    expect(
      resolveStatusRunFilter({
        candidateSystemIds: ["s1", "s2"],
        readableSystemIds: ["s1"],
        candidateConfigurationIds: ["c1"],
        readableConfigurationIds: ["c1"],
      }),
    ).toEqual({ systemIds: ["s1"] });
  });
});

describe("resolveStatusRunFilterForCaller", () => {
  const systems = ["public-sys", "private-sys"];
  const configs = ["public-cfg", "private-cfg"];
  const privateIds = {
    "catalog.system": ["private-sys"],
    "healthcheck.healthcheck": ["private-cfg"],
  };

  test("a global-rule holder without grants loses only the private ids", async () => {
    const filter = await resolveStatusRunFilterForCaller({
      auth: fakeAuth({ privateIds }),
      user: user(["catalog.system.read", "healthcheck.healthcheck.status.read"]),
      candidateSystemIds: systems,
      candidateConfigurationIds: configs,
    });
    expect(filter).toEqual({
      systemIds: ["public-sys"],
      configurationIds: ["public-cfg"],
    });
  });

  test("a team-grant holder keeps the private ids they are granted", async () => {
    const filter = await resolveStatusRunFilterForCaller({
      auth: fakeAuth({ privateIds, granted: ["private-sys", "private-cfg"] }),
      user: user(["catalog.system.read"]),
      candidateSystemIds: systems,
      candidateConfigurationIds: configs,
    });
    expect(filter).toEqual({});
  });

  test("a caller with neither global system read nor grants sees no system", async () => {
    const filter = await resolveStatusRunFilterForCaller({
      auth: fakeAuth({ privateIds }),
      user: user([]),
      candidateSystemIds: systems,
      candidateConfigurationIds: configs,
    });
    expect(filter.systemIds).toEqual([]);
  });

  test("public data is unchanged for anyone with global system read", async () => {
    const filter = await resolveStatusRunFilterForCaller({
      auth: fakeAuth({}),
      user: user(["catalog.system.read"]),
      candidateSystemIds: ["public-sys"],
      candidateConfigurationIds: ["public-cfg"],
    });
    expect(filter).toEqual({});
  });

  test("anonymous callers are decided by the anonymous role's system rule", async () => {
    expect(
      await resolveStatusRunFilterForCaller({
        auth: fakeAuth({}),
        user: undefined,
        candidateSystemIds: systems,
        candidateConfigurationIds: configs,
      }),
    ).toEqual({});
    expect(
      await resolveStatusRunFilterForCaller({
        auth: fakeAuth({ anonymousRules: [] }),
        user: undefined,
        candidateSystemIds: systems,
        candidateConfigurationIds: configs,
      }),
    ).toEqual({ systemIds: [] });
  });

  test("anonymous callers never see team-private systems or configurations", async () => {
    expect(
      await resolveStatusRunFilterForCaller({
        auth: fakeAuth({ privateIds }),
        user: undefined,
        candidateSystemIds: systems,
        candidateConfigurationIds: configs,
      }),
    ).toEqual({
      systemIds: ["public-sys"],
      configurationIds: ["public-cfg"],
    });
  });

  test("anonymous fails CLOSED when the privacy lookup errors", async () => {
    expect(
      await resolveStatusRunFilterForCaller({
        auth: fakeAuth({ fail: true }),
        user: undefined,
        candidateSystemIds: systems,
        candidateConfigurationIds: configs,
      }),
    ).toEqual({ systemIds: [], configurationIds: [] });
  });

  test("services are unrestricted without any auth lookup", async () => {
    const calls: ListCall[] = [];
    expect(
      await resolveStatusRunFilterForCaller({
        auth: fakeAuth({ calls }),
        user: { type: "service", pluginId: "status-page" },
        candidateSystemIds: systems,
        candidateConfigurationIds: configs,
      }),
    ).toEqual({});
    expect(calls).toHaveLength(0);
  });

  test("fails CLOSED when the auth lookup errors", async () => {
    const filter = await resolveStatusRunFilterForCaller({
      auth: fakeAuth({ fail: true }),
      user: user(["catalog.system.read"]),
      candidateSystemIds: systems,
      candidateConfigurationIds: configs,
    });
    expect(filter).toEqual({ systemIds: [], configurationIds: [] });
  });
});

describe("statusRunFilterAllows (getAggregatedHistory's single slice)", () => {
  const slice = { systemId: "s1", configurationId: "c1" };
  test("an unrestricted filter allows it", () => {
    expect(statusRunFilterAllows({ filter: {}, ...slice })).toBe(true);
  });
  test("a filter that keeps both ids allows it", () => {
    expect(
      statusRunFilterAllows({
        filter: { systemIds: ["s1"], configurationIds: ["c1"] },
        ...slice,
      }),
    ).toBe(true);
  });
  test("a filter that drops the configuration or the system refuses it", () => {
    expect(statusRunFilterAllows({ filter: { configurationIds: [] }, ...slice })).toBe(false);
    expect(statusRunFilterAllows({ filter: { systemIds: ["s2"] }, ...slice })).toBe(false);
  });
});
