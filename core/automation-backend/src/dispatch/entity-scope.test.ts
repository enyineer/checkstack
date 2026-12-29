import { describe, it, expect } from "bun:test";
import type { Logger } from "@checkstack/common";
import { systemRule } from "./run-as";
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import {
  enrichScopeWithEntities,
  MAX_RESOLVED_SYSTEMS,
  type EntityKindResolver,
} from "./state-scope";

const noopLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as unknown as Logger;

function collectingLogger(): { logger: Logger; warnings: string[] } {
  const warnings: string[] = [];
  const logger = {
    debug: () => {},
    info: () => {},
    warn: (msg: string) => warnings.push(msg),
    error: () => {},
  } as unknown as Logger;
  return { logger, warnings };
}

/** Resolver factory recording the ids each kind was asked for. */
function makeResolvers(
  data: Record<string, Record<string, Record<string, unknown>>>,
  opts?: { throwsKind?: string },
) {
  const calls: Record<string, string[][]> = {};
  const resolverFor = (kind: string): EntityKindResolver | undefined => {
    if (!(kind in data) && kind !== opts?.throwsKind) return undefined;
    return async (ids) => {
      (calls[kind] ??= []).push([...ids]);
      if (opts?.throwsKind === kind) throw new Error("resolver down");
      const out: Record<string, Record<string, unknown>> = {};
      for (const id of ids) {
        const row = data[kind]?.[id];
        if (row) out[id] = row;
      }
      return out;
    };
  };
  return { calls, resolverFor };
}

describe("enrichScopeWithEntities", () => {
  it("folds state.<kind>.<id> for resolved refs", async () => {
    const { resolverFor } = makeResolvers({
      incident: { "inc-1": { status: "open", severity: "high" } },
    });
    const scope: Record<string, unknown> = {};
    await enrichScopeWithEntities({
      scope,
      logger: noopLogger,
      refs: [{ kind: "incident", id: "inc-1" }],
      readRequirements: () => [],
      runAsAccess: fakeRunAsAccess(),
      resolverFor,
    });
    const state = scope.state as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    expect(state.incident!["inc-1"]).toEqual({ status: "open", severity: "high" });
  });

  it("groups + de-dupes ids per kind into one resolver call", async () => {
    const { calls, resolverFor } = makeResolvers({
      incident: {
        "inc-1": { status: "open" },
        "inc-2": { status: "resolved" },
      },
    });
    const scope: Record<string, unknown> = {};
    await enrichScopeWithEntities({
      scope,
      logger: noopLogger,
      refs: [
        { kind: "incident", id: "inc-1" },
        { kind: "incident", id: "inc-2" },
        { kind: "incident", id: "inc-1" }, // duplicate
      ],
      readRequirements: () => [],
      runAsAccess: fakeRunAsAccess(),
      resolverFor,
    });
    expect(calls.incident).toEqual([["inc-1", "inc-2"]]);
  });

  it("folds state.<kind>.<id> only and never sets scope.health", async () => {
    // `scope.health` is owned exclusively by the rich `enrichScopeWithState`
    // path; this generic entity path must never write it, even for an
    // entity kind. (The dispatch wait re-eval also excludes the `health`
    // kind here, so health is resolved at most once per scope build.)
    const { resolverFor } = makeResolvers({
      incident: { "inc-1": { status: "open", severity: "high" } },
    });
    const scope: Record<string, unknown> = {};
    await enrichScopeWithEntities({
      scope,
      logger: noopLogger,
      refs: [{ kind: "incident", id: "inc-1" }],
      readRequirements: () => [],
      runAsAccess: fakeRunAsAccess(),
      resolverFor,
    });
    const state = scope.state as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    expect(state.incident!["inc-1"]).toEqual({
      status: "open",
      severity: "high",
    });
    expect(scope.health).toBeUndefined();
  });

  it("fails open and warns when a kind has no resolver", async () => {
    const { resolverFor } = makeResolvers({ incident: {} });
    const { logger, warnings } = collectingLogger();
    const scope: Record<string, unknown> = {};
    await enrichScopeWithEntities({
      scope,
      logger,
      refs: [{ kind: "unknownkind", id: "x" }],
      readRequirements: () => [],
      runAsAccess: fakeRunAsAccess(),
      resolverFor,
    });
    expect(warnings.some((w) => w.includes("no resolver for kind"))).toBe(true);
    expect(scope.state).toEqual({});
  });

  it("fails open and warns when a resolver throws", async () => {
    const { resolverFor } = makeResolvers(
      { incident: {} },
      { throwsKind: "incident" },
    );
    const { logger, warnings } = collectingLogger();
    const scope: Record<string, unknown> = {};
    await enrichScopeWithEntities({
      scope,
      logger,
      refs: [{ kind: "incident", id: "inc-1" }],
      readRequirements: () => [],
      runAsAccess: fakeRunAsAccess(),
      resolverFor,
    });
    expect(warnings.some((w) => w.includes("failed to resolve kind"))).toBe(true);
  });

  it("caps the resolved set and warns over the limit", async () => {
    const incident: Record<string, Record<string, unknown>> = {};
    const refs = Array.from({ length: MAX_RESOLVED_SYSTEMS + 5 }, (_, i) => {
      incident[`inc-${i}`] = { status: "open" };
      return { kind: "incident", id: `inc-${i}` };
    });
    const { calls, resolverFor } = makeResolvers({ incident });
    const { logger, warnings } = collectingLogger();
    const scope: Record<string, unknown> = {};
    await enrichScopeWithEntities({
      scope,
      logger,
      refs,
      resolverFor,
      readRequirements: () => [],
      runAsAccess: fakeRunAsAccess(),
    });
    expect(calls.incident![0]!.length).toBe(MAX_RESOLVED_SYSTEMS);
    expect(warnings.some((w) => w.includes("cap reached"))).toBe(true);
  });

  it("leaves out what the service account may not read, also a value read before", async () => {
    const { resolverFor } = makeResolvers({
      window: { "w-1": { open: true }, "w-2": { open: true } },
    });
    const { logger } = collectingLogger();
    const scope: Record<string, unknown> = {
      state: { window: { "w-2": { open: false } } },
    };
    await enrichScopeWithEntities({
      scope,
      logger,
      refs: [
        { kind: "window", id: "w-1" },
        { kind: "window", id: "w-2" },
      ],
      resolverFor,
      readRequirements: ({ id }) => [{ rule: systemRule("read"), ids: [id] }],
      runAsAccess: fakeRunAsAccess({ accessRules: [], roles: { "catalog.system:w-1": "read" } }),
    });
    expect(scope.state).toEqual({ window: { "w-1": { open: true } } });
  });

  it("leaves a kind unresolved that does not say who may read it", async () => {
    const { resolverFor } = makeResolvers({ window: { "w-1": { open: true } } });
    const { logger, warnings } = collectingLogger();
    const scope: Record<string, unknown> = {};
    await enrichScopeWithEntities({
      scope,
      logger,
      refs: [{ kind: "window", id: "w-1" }],
      resolverFor,
      readRequirements: () => undefined,
      runAsAccess: fakeRunAsAccess(),
    });
    expect(scope.state).toEqual({ window: {} });
    expect(warnings.some((w) => w.includes("readRequires"))).toBe(true);
  });

  it("preserves an existing scope.state namespace", async () => {
    const { resolverFor } = makeResolvers({
      incident: { "inc-1": { status: "open" } },
    });
    const scope: Record<string, unknown> = {
      state: { maintenance: { "m-1": { status: "scheduled" } } },
    };
    await enrichScopeWithEntities({
      scope,
      logger: noopLogger,
      refs: [{ kind: "incident", id: "inc-1" }],
      readRequirements: () => [],
      runAsAccess: fakeRunAsAccess(),
      resolverFor,
    });
    const state = scope.state as Record<string, Record<string, unknown>>;
    expect(state.maintenance!["m-1"]).toEqual({ status: "scheduled" });
    expect(state.incident!["inc-1"]).toEqual({ status: "open" });
  });
});
