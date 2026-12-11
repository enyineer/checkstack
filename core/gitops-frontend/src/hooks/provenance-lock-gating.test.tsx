import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { renderHook } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";

/**
 * Regression: a team-scoped user with no role (no global
 * `gitops.provenance.read`) opened the health check list / editor and got a
 * 403 from `listSyncedProvenance` / `getProvenance` on every page. The lock
 * hooks must use the gate-fused query, which never fires a call the caller
 * is not authorized for.
 */

const calls: string[] = [];
const fakeQuery = (name: string, kind: "plain" | "gated") => () => {
  calls.push(`${name}:${kind}`);
  return {
    data: undefined,
    isLoading: false,
    allowed: false,
    accessLoading: false,
  };
};
const fakeClient = {
  listSyncedProvenance: {
    useQuery: fakeQuery("listSyncedProvenance", "plain"),
    useGatedQuery: fakeQuery("listSyncedProvenance", "gated"),
  },
  getProvenance: {
    useQuery: fakeQuery("getProvenance", "plain"),
    useGatedQuery: fakeQuery("getProvenance", "gated"),
  },
};

const realFrontendApiModule = { ...realFrontendApi };
mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  usePluginClient: () => fakeClient,
}));
afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { useProvenanceLocks } = await import("./useProvenanceLocks");
const { useProvenanceLock } = await import("./useProvenanceLock");

beforeEach(() => {
  calls.length = 0;
});

describe("provenance lock hooks", () => {
  it("useProvenanceLocks queries through the gate and reports no lock when denied", () => {
    const { result } = renderHook(() => useProvenanceLocks());
    expect(calls).toEqual(["listSyncedProvenance:gated"]);
    expect(result.current.isLoading).toBe(false);
    expect(
      result.current.getLock({ kind: "HealthCheck", entityId: "x" }).isLocked,
    ).toBe(false);
  });

  it("useProvenanceLock queries through the gate and reports no lock when denied", () => {
    const { result } = renderHook(() =>
      useProvenanceLock({ kind: "HealthCheck", entityId: "x" }),
    );
    expect(calls).toEqual(["getProvenance:gated"]);
    expect(result.current.isLocked).toBe(false);
    expect(result.current.isLoading).toBe(false);
  });
});
