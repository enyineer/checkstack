import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import { type ReconcileContext } from "@checkstack/gitops-backend-api";
import {
  SATELLITE_CONFIG_CHANGED,
  SATELLITE_STATUS_CHANGED,
  type SatelliteWithStatus,
} from "@checkstack/satellite-common";
import {
  createMockLogger,
  createMockRpcContext,
} from "@checkstack/test-utils-backend";
import type { SatelliteService } from "./service";
import {
  createSatelliteLifecycle,
  type SatelliteLifecycleStore,
} from "./satellite-lifecycle";
import { createSatelliteRouter } from "./router";
import { buildSatelliteKind } from "./satellite-gitops-kinds";
import type { SatelliteLivenessCache } from "./liveness-cache";

/**
 * Parity: a GitOps write and the RPC router's write of a satellite MUST have
 * the same side effects (problems cleanup, the `satellite.removed` hook, the
 * status / config signals). Both paths run against the same fakes; the
 * recorded effects are compared.
 */

type Effect =
  | { kind: "signal"; id: string; payload: unknown }
  | { kind: "removeProblems"; satelliteId: string }
  | { kind: "emitAccessRevoked"; satelliteId: string }
  | { kind: "emitRemoved"; satelliteId: string };

/** In-memory satellite store with the methods the lifecycle drives. */
function createFakeStore(): SatelliteLifecycleStore & {
  rows: Map<string, SatelliteWithStatus>;
} {
  const rows = new Map<string, SatelliteWithStatus>();
  let next = 0;
  return {
    rows,
    createSatellite: async ({ name, region, tags }) => {
      next += 1;
      const satellite: SatelliteWithStatus = {
        id: `00000000-0000-4000-8000-00000000000${next}`,
        name,
        region,
        tags,
        capabilities: [],
        strategyReadiness: {},
        createdAt: new Date("2026-01-01T00:00:00Z"),
        status: "offline",
      };
      rows.set(satellite.id, satellite);
      return { satellite, plaintextToken: "csat_token" };
    },
    updateSatelliteMetadata: async ({ id, name, region, tags }) => {
      const row = rows.get(id);
      if (!row) return undefined;
      const updated = {
        ...row,
        name: name ?? row.name,
        region: region ?? row.region,
        tags: tags ?? row.tags,
      };
      rows.set(id, updated);
      return updated;
    },
    deleteSatellite: async (id) => {
      rows.delete(id);
    },
    rotateSatelliteToken: async (id) => {
      const satellite = rows.get(id);
      return satellite && { satellite, plaintextToken: "csat_new" };
    },
    getSatellite: async (id) => rows.get(id),
    getSatelliteByName: async (name) =>
      [...rows.values()].find((row) => row.name === name),
  };
}

function world() {
  const store = createFakeStore();
  const effects: Effect[] = [];
  const broadcast = async <T,>({
    signal,
    payload,
  }: {
    signal: { id: string };
    payload: T;
  }) => {
    effects.push({ kind: "signal", id: signal.id, payload });
  };
  const lifecycle = createSatelliteLifecycle({
    service: store,
    signalService: { broadcast },
    logger: createMockLogger(),
    removeProblems: async ({ satelliteId }) => {
      effects.push({ kind: "removeProblems", satelliteId });
    },
    emitAccessRevoked: async ({ satelliteId }) => {
      effects.push({ kind: "emitAccessRevoked", satelliteId });
    },
    emitRemoved: async ({ satelliteId }) => {
      effects.push({ kind: "emitRemoved", satelliteId });
    },
  });
  const router = createSatelliteRouter({
    // The router's non-write reads are not exercised here.
    service: store as unknown as SatelliteService,
    lifecycle,
    livenessCache: {} as SatelliteLivenessCache,
    platformInfo: { releaseVersion: "1.0.0" },
  });
  const kind = buildSatelliteKind({ getLifecycle: () => lifecycle });
  const context = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "satellite" }),
    broadcastSignal: broadcast,
  });
  const reconcileContext: ReconcileContext = {
    logger: createMockLogger(),
    resolveEntityRef: async () => undefined,
    resolveSecretsBySchema: async ({ value }) => ({
      resolved: value,
      warnings: [],
    }),
  } as ReconcileContext;
  return { store, effects, router, kind, context, reconcileContext };
}

const manifest = (name: string, region: string) => ({
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "Satellite",
  metadata: { name, labels: { tier: "prod" } },
  spec: { region },
});

describe("Satellite: GitOps and RPC writes have the same side effects", () => {
  it("create", async () => {
    const rpc = world();
    const created = await call(
      rpc.router.createSatellite,
      { name: "eu-west-1", region: "eu-west-1", tags: { tier: "prod" } },
      { context: rpc.context },
    );

    const gitops = world();
    const { entityId } = await gitops.kind.reconcile({
      entity: manifest("eu-west-1", "eu-west-1"),
      context: gitops.reconcileContext,
    });

    expect(entityId).toBe(created.satellite.id);
    expect(gitops.effects).toEqual(rpc.effects);
    expect(rpc.effects).toEqual([
      {
        kind: "signal",
        id: SATELLITE_CONFIG_CHANGED.id,
        payload: { satelliteId: created.satellite.id },
      },
    ]);
  });

  it("update", async () => {
    const rpc = world();
    const { satellite } = await rpc.store.createSatellite({
      name: "eu-west-1",
      region: "eu-west-1",
      tags: {},
    });
    await call(
      rpc.router.updateSatellite,
      { id: satellite.id, name: "eu-west-1", region: "eu-west-2", tags: { tier: "prod" } },
      { context: rpc.context },
    );

    const gitops = world();
    const seeded = await gitops.store.createSatellite({
      name: "eu-west-1",
      region: "eu-west-1",
      tags: {},
    });
    await gitops.kind.reconcile({
      entity: manifest("eu-west-1", "eu-west-2"),
      existingEntityId: seeded.satellite.id,
      context: gitops.reconcileContext,
    });

    expect(gitops.effects).toEqual(rpc.effects);
    expect(gitops.store.rows.get(seeded.satellite.id)).toEqual(
      rpc.store.rows.get(satellite.id),
    );
  });

  it("delete cleans up problems, emits satellite.removed and the offline status", async () => {
    const rpc = world();
    const { satellite } = await rpc.store.createSatellite({
      name: "eu-west-1",
      region: "eu-west-1",
      tags: {},
    });
    await call(rpc.router.deleteSatellite, { id: satellite.id }, { context: rpc.context });

    const gitops = world();
    const seeded = await gitops.store.createSatellite({
      name: "eu-west-1",
      region: "eu-west-1",
      tags: {},
    });
    await gitops.kind.delete!({
      entityName: "eu-west-1",
      entityId: seeded.satellite.id,
      context: gitops.reconcileContext,
    });

    expect(gitops.effects).toEqual(rpc.effects);
    // Regression: the GitOps delete used to skip all three.
    expect(gitops.effects).toEqual([
      { kind: "emitAccessRevoked", satelliteId: seeded.satellite.id },
      { kind: "removeProblems", satelliteId: seeded.satellite.id },
      { kind: "emitRemoved", satelliteId: seeded.satellite.id },
      {
        kind: "signal",
        id: SATELLITE_STATUS_CHANGED.id,
        payload: {
          satelliteId: seeded.satellite.id,
          status: "offline",
          name: "eu-west-1",
          region: "eu-west-1",
        },
      },
    ]);
    expect(gitops.store.rows.size).toBe(0);
  });

  it("deleting a satellite that is already gone has no side effects on either path", async () => {
    const rpc = world();
    await call(
      rpc.router.deleteSatellite,
      { id: "00000000-0000-4000-8000-0000000000ff" },
      { context: rpc.context },
    );
    const gitops = world();
    await gitops.kind.delete!({
      entityName: "gone",
      entityId: "00000000-0000-4000-8000-0000000000ff",
      context: gitops.reconcileContext,
    });
    expect(rpc.effects).toEqual([]);
    expect(gitops.effects).toEqual([]);
  });

  it("adopting a UI-created satellite by name goes through the same update path", async () => {
    const gitops = world();
    const ui = await gitops.store.createSatellite({
      name: "eu-west-1",
      region: "eu-west-1",
      tags: {},
    });
    const { entityId } = await gitops.kind.reconcile({
      entity: manifest("eu-west-1", "eu-west-2"),
      context: gitops.reconcileContext,
    });
    expect(entityId).toBe(ui.satellite.id);
    expect(gitops.store.rows.size).toBe(1);
    expect(gitops.effects).toEqual([
      {
        kind: "signal",
        id: SATELLITE_CONFIG_CHANGED.id,
        payload: { satelliteId: ui.satellite.id },
      },
    ]);
  });
});
