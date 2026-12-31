import { describe, expect, it } from "bun:test";
import {
  decideEnvironmentFieldsScope,
  redactEnvironmentFields,
  resolveVisibleEnvironmentFieldIds,
  type EnvironmentFieldsAuth,
} from "./environment-fields-access";

/**
 * Behavioral pin for the handler-enforced environment-fields read rule
 * (documented on listEnvironments / getEnvironment / listSystemEnvironments via
 * `accessNote`). Fields are readable by exactly the callers who could ATTACH a
 * system to the environment (they manage any system), plus its editors.
 */
describe("decideEnvironmentFieldsScope", () => {
  it("service principals read every environment's fields", () => {
    expect(
      decideEnvironmentFieldsScope({
        principal: "service",
        accessRules: [],
        managesAnySystem: false,
      }),
    ).toBe("all");
  });

  it("anonymous callers never read fields, whatever rules are passed", () => {
    expect(
      decideEnvironmentFieldsScope({
        principal: "anonymous",
        accessRules: ["*"],
        managesAnySystem: true,
      }),
    ).toBe("none");
  });

  for (const rule of ["*", "catalog.system.manage", "catalog.environment.manage"]) {
    it(`a global-rule holder (${rule}) reads every environment's fields`, () => {
      expect(
        decideEnvironmentFieldsScope({
          principal: "user",
          accessRules: [rule],
          managesAnySystem: false,
        }),
      ).toBe("all");
    });
  }

  it("a team user who manages any system (can attach) reads every environment's fields", () => {
    expect(
      decideEnvironmentFieldsScope({
        principal: "user",
        accessRules: ["catalog.system.read"],
        managesAnySystem: true,
      }),
    ).toBe("all");
  });

  it("a user who cannot attach reads only the environments they may edit", () => {
    expect(
      decideEnvironmentFieldsScope({
        principal: "user",
        accessRules: ["catalog.system.read", "catalog.environment.read"],
        managesAnySystem: false,
      }),
    ).toBe("manageable-only");
  });
});

function makeAuth({
  managesAnySystem = false,
  editable = [] as string[],
  fail = false,
} = {}): { auth: EnvironmentFieldsAuth; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    auth: {
      hasAnyTypeGrant: async ({ objectType, action }) => {
        calls.push(`hasAnyTypeGrant:${objectType}:${action}`);
        if (fail) throw new Error("down");
        return { hasGrant: managesAnySystem };
      },
      listAccessibleObjectIds: async ({ objectType, objectIds, action }) => {
        calls.push(`list:${objectType}:${action}`);
        if (fail) throw new Error("down");
        return objectIds.filter((id) => editable.includes(id));
      },
    },
  };
}

const envIds = ["teamA-env", "teamB-env"];

describe("resolveVisibleEnvironmentFieldIds", () => {
  it("service: all ids without asking the auth service", async () => {
    const { auth, calls } = makeAuth();
    const visible = await resolveVisibleEnvironmentFieldIds({
      user: { type: "service" },
      auth,
      environmentIds: envIds,
    });
    expect([...visible].toSorted()).toEqual(envIds);
    expect(calls).toEqual([]);
  });

  it("anonymous: none", async () => {
    const { auth } = makeAuth({ managesAnySystem: true, editable: envIds });
    const visible = await resolveVisibleEnvironmentFieldIds({
      user: undefined,
      auth,
      environmentIds: envIds,
    });
    expect(visible.size).toBe(0);
  });

  it("global system manager: all ids", async () => {
    const { auth, calls } = makeAuth();
    const visible = await resolveVisibleEnvironmentFieldIds({
      user: { type: "user", id: "u", accessRules: ["catalog.system.manage"] },
      auth,
      environmentIds: envIds,
    });
    expect(visible.size).toBe(2);
    expect(calls).toEqual([]);
  });

  it("Team A member managing System A reads Team B's environment too (can attach it)", async () => {
    const { auth, calls } = makeAuth({
      managesAnySystem: true,
      editable: ["teamA-env"],
    });
    const visible = await resolveVisibleEnvironmentFieldIds({
      user: { type: "user", id: "a", accessRules: [] },
      auth,
      environmentIds: envIds,
    });
    expect([...visible].toSorted()).toEqual(envIds);
    // Attach is gated on MANAGE of a concrete system, not a creator grant.
    expect(calls).toEqual(["hasAnyTypeGrant:catalog.system:manage"]);
  });

  it("environment-only editor without any system: only their own environment", async () => {
    const { auth } = makeAuth({ managesAnySystem: false, editable: ["teamA-env"] });
    const visible = await resolveVisibleEnvironmentFieldIds({
      user: { type: "application", id: "app", accessRules: [] },
      auth,
      environmentIds: envIds,
    });
    expect([...visible]).toEqual(["teamA-env"]);
  });

  it("plain viewer (no system or environment grant): none", async () => {
    const { auth } = makeAuth();
    const visible = await resolveVisibleEnvironmentFieldIds({
      user: { type: "user", id: "v", accessRules: ["catalog.environment.read"] },
      auth,
      environmentIds: envIds,
    });
    expect(visible.size).toBe(0);
  });

  it("fails closed when the auth service errors", async () => {
    const { auth } = makeAuth({ fail: true });
    const visible = await resolveVisibleEnvironmentFieldIds({
      user: { type: "user", id: "u", accessRules: [] },
      auth,
      environmentIds: envIds,
    });
    expect(visible.size).toBe(0);
  });
});

describe("redactEnvironmentFields", () => {
  it("nulls metadata and flags fieldsHidden only for non-visible ids", () => {
    const environments: Array<{
      id: string;
      metadata: Record<string, unknown> | null;
    }> = [
      { id: "a", metadata: { baseUrl: "https://a" } },
      { id: "b", metadata: { baseUrl: "https://b" } },
    ];
    const result = redactEnvironmentFields({
      environments,
      visibleIds: new Set(["a"]),
    });
    expect(result).toEqual([
      { id: "a", metadata: { baseUrl: "https://a" } },
      { id: "b", metadata: null, fieldsHidden: true },
    ]);
  });
});
