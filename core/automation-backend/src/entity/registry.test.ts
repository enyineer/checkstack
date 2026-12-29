import type { RunAsRule } from "@checkstack/automation-backend-api";
import { entityKind } from "@checkstack/common";
import { describe, it, expect } from "bun:test";
import { z } from "zod";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";

import { createEntityRegistry, isEntityKindOwnedBy } from "./registry";
import { createChangeEmitter } from "./change-emitter";
import { createFakeEntityStore } from "./fake-entity-store";
import { createRunSecretRegistry } from "../dispatch/run-secret-registry";

function makeRegistry() {
  const secretRegistry = createRunSecretRegistry();
  const emitter = createChangeEmitter();
  return createEntityRegistry({ secretRegistry, emitter });
}

const stateSchema = z.object({ status: z.string(), region: z.string() });
/** A trivial plugin `read` returning nothing — every kind needs one (Model B). */
const emptyRead = async () => ({});

describe("entity registry — validation (§6.3)", () => {
  it("rejects a missing/empty kind", () => {
    const reg = makeRegistry();
    expect(() =>
      reg.defineEntity({ kind: entityKind("   "), state: stateSchema, read: emptyRead }),
    ).toThrow(/non-empty string/);
  });

  it("rejects a non-z.object state (hard fail)", () => {
    const reg = makeRegistry();
    expect(() =>
      reg.defineEntity({
        kind: entityKind("bad"),
        // @ts-expect-error — deliberately not a z.object
        state: z.string(),
        read: emptyRead,
      }),
    ).toThrow(/must be a z\.object/);
  });

  it("rejects a duplicate kind (globally unique)", () => {
    const reg = makeRegistry();
    reg.defineEntity({ kind: entityKind("incident"), state: stateSchema, read: emptyRead });
    expect(() =>
      reg.defineEntity({
        kind: entityKind("incident"),
        state: stateSchema,
        read: emptyRead,
      }),
    ).toThrow(/Duplicate automation\.entityKind "incident"/);
  });

  it("rejects a missing `read` (Model B requires a plugin read accessor)", () => {
    const reg = makeRegistry();
    expect(() =>
      // @ts-expect-error — `read` is required in Model B
      reg.defineEntity({ kind: entityKind("incident"), state: stateSchema }),
    ).toThrow(/`read` must be a function/);
  });

  it("names both plugins when two plugins define the same kind", () => {
    const reg = makeRegistry();
    reg
      .forPlugin({ owner: { pluginId: "health" } })
      .defineEntity({ kind: entityKind("health"), state: stateSchema, read: emptyRead });
    expect(() =>
      reg
        .forPlugin({ owner: { pluginId: "healthcheck" } })
        .defineEntity({ kind: entityKind("health"), state: stateSchema, read: emptyRead }),
    ).toThrow(/health.*healthcheck/);
  });

  it("refuses a kind that does not name its owning plugin", () => {
    const reg = makeRegistry();
    expect(() =>
      reg
        .forPlugin({ owner: { pluginId: "my-plugin" } })
        .defineEntity({ kind: entityKind("incident"), state: stateSchema, read: emptyRead }),
    ).toThrow(/cannot register entity kind "incident"/);
  });

  it("drops an uninstalled plugin's kinds, resolvers and declarations, leaving others", () => {
    const reg = makeRegistry();
    const gone = reg.forPlugin({ owner: { pluginId: "entity-uninstalled" } });
    const kept = reg.forPlugin({ owner: { pluginId: "entity-kept" } });
    gone.defineEntity({ kind: entityKind("entity-uninstalled-gone"), state: stateSchema, read: emptyRead });
    kept.defineEntity({ kind: entityKind("entity-kept-kept"), state: stateSchema, read: emptyRead });
    gone.declareNonReactiveState({ table: "gone_t", reason: "raw-sample", note: "n" });
    kept.declareNonReactiveState({ table: "kept_t", reason: "raw-sample", note: "n" });

    unregisterAllRegistriesByOwner({ pluginId: "entity-uninstalled" });

    expect(reg.getKinds()).toEqual(["entity-kept-kept"]);
    expect(reg.entityResolverFor("entity-uninstalled-gone")).toBeUndefined();
    expect(reg.entityResolverFor("entity-kept-kept")).toBeDefined();
    expect(reg.getNonReactiveDeclarations().map((d) => d.table)).toEqual(["kept_t"]);
    // The kind is free again (a reinstall can define it).
    expect(() =>
      gone.defineEntity({ kind: entityKind("entity-uninstalled-gone"), state: stateSchema, read: emptyRead }),
    ).not.toThrow();
  });

  it("tracks registered kinds in order", () => {
    const reg = makeRegistry();
    reg.defineEntity({ kind: entityKind("a"), state: stateSchema, read: emptyRead });
    reg.defineEntity({ kind: entityKind("b"), state: stateSchema, read: emptyRead });
    expect(reg.getKinds()).toEqual(["a", "b"]);
  });
});

describe("entity registry — declareNonReactiveState", () => {
  it("records declarations for the lint rule", () => {
    const reg = makeRegistry();
    reg.declareNonReactiveState({
      table: "health_check_runs",
      reason: "raw-sample",
      note: "firehose; the aggregate is the entity",
    });
    const decls = reg.getNonReactiveDeclarations();
    expect(decls).toHaveLength(1);
    expect(decls[0]).toEqual({
      table: "health_check_runs",
      reason: "raw-sample",
      note: "firehose; the aggregate is the entity",
    });
  });
});

describe("entity registry — store binding", () => {
  it("throws a clear error if a handle mutates before the store is bound", async () => {
    const reg = makeRegistry();
    const store = createFakeEntityStore();
    const handle = reg.defineEntity({
      kind: entityKind("incident"),
      state: stateSchema,
      read: store.readFor("incident"),
    });
    expect(reg.hasStore).toBe(false);
    await expect(
      handle.mutate({
        id: "inc-1",
        apply: async () => {
          store.rows.set("incident:inc-1", { status: "open", region: "eu" });
          return { status: "open", region: "eu" };
        },
      }),
    ).rejects.toThrow(/store not initialized/);
  });

  it("works once the store is bound", async () => {
    const reg = makeRegistry();
    const store = createFakeEntityStore();
    const handle = reg.defineEntity({
      kind: entityKind("incident"),
      state: stateSchema,
      read: store.readFor("incident"),
    });
    reg.setStore({ store });
    expect(reg.hasStore).toBe(true);
    await handle.mutate({
      id: "inc-1",
      apply: async () => {
        store.rows.set("incident:inc-1", { status: "open", region: "eu" });
        return { status: "open", region: "eu" };
      },
    });
    expect(store.rows.get("incident:inc-1")).toEqual({
      status: "open",
      region: "eu",
    });
  });
});

describe("entity registry — Model B read + entityResolverFor", () => {
  const incidentSchema = z.object({ status: z.string(), severity: z.string() });

  it("rejects a `read` that is not a function", () => {
    const reg = makeRegistry();
    expect(() =>
      reg.defineEntity({
        kind: entityKind("incident"),
        state: incidentSchema,
        // @ts-expect-error — deliberately not a function
        read: 42,
      }),
    ).toThrow(/`read` must be a function/);
  });

  it("entityResolverFor routes a kind to its plugin `read`", async () => {
    const reg = makeRegistry();
    const read = async (ids: ReadonlyArray<string>) => {
      const out: Record<string, { status: string; severity: string }> = {};
      for (const id of ids) out[id] = { status: "open", severity: "high" };
      return out;
    };
    reg.defineEntity({ kind: entityKind("incident"), state: incidentSchema, read });
    const resolver = reg.entityResolverFor("incident");
    expect(resolver).toBeDefined();
    expect(await resolver!(["inc-1"])).toEqual({
      "inc-1": { status: "open", severity: "high" },
    });
  });

  it("entityResolverFor routes a plugin-backed kind through its `read` over a backing map", async () => {
    const reg = makeRegistry();
    const store = createFakeEntityStore();
    reg.defineEntity({
      kind: entityKind("health"),
      state: incidentSchema,
      read: store.readFor("health"),
    });
    reg.setStore({ store });
    store.rows.set("health:sys-1", { status: "open", severity: "low" });
    const resolver = reg.entityResolverFor("health");
    expect(resolver).toBeDefined();
    expect(await resolver!(["sys-1"])).toEqual({
      "sys-1": { status: "open", severity: "low" },
    });
  });

  it("entityResolverFor returns undefined for an unknown kind", () => {
    const reg = makeRegistry();
    expect(reg.entityResolverFor("nope")).toBeUndefined();
  });
});

describe("isEntityKindOwnedBy", () => {
  it("accepts a kind that names its owner", () => {
    expect(isEntityKindOwnedBy({ kind: "incident", pluginId: "incident" })).toBe(true);
    expect(isEntityKindOwnedBy({ kind: "catalog-system", pluginId: "catalog" })).toBe(true);
    expect(isEntityKindOwnedBy({ kind: "health", pluginId: "healthcheck" })).toBe(true);
    expect(isEntityKindOwnedBy({ kind: "oncall.schedule", pluginId: "oncall" })).toBe(true);
  });

  it("refuses a kind that squats another plugin's name", () => {
    expect(isEntityKindOwnedBy({ kind: "incident", pluginId: "my-plugin" })).toBe(false);
    expect(isEntityKindOwnedBy({ kind: "catalog.system", pluginId: "other" })).toBe(false);
  });
});

describe("entity registry - who may read a kind", () => {
  const rule: RunAsRule = {
    pluginId: "test",
    resource: "thing",
    level: "read",
    qualifiedId: "test.thing.read",
    resourceLabel: "Thing",
    resourceLabelPlural: "Things",
  };

  it("answers from the kind's own declaration, with the parsed state", () => {
    const reg = makeRegistry();
    reg.defineEntity({
      kind: entityKind("thing"),
      state: stateSchema,
      read: emptyRead,
      readRequires: ({ id, state }) => [{ rule, ids: [id, state.region] }],
    });
    const state = { status: "ok", region: "eu" };
    expect(
      reg.readRequirements({ kind: "thing", id: "t1", state, deleted: false }),
    ).toEqual([{ rule, ids: ["t1", "eu"] }]);
  });

  it("answers nothing for a kind, or a state, it does not know", () => {
    const reg = makeRegistry();
    reg.defineEntity({
      kind: entityKind("silent"),
      state: stateSchema,
      read: emptyRead,
    });
    for (const kind of ["silent", "unknown"]) {
      expect(
        reg.readRequirements({ kind, id: "t1", state: {}, deleted: false }),
      ).toBeUndefined();
    }
  });
});
