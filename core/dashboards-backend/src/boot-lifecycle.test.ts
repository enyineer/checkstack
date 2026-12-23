import { describe, expect, it } from "bun:test";
import type { EmitHookFn } from "@checkstack/backend-api";
import { dashboardsResourceTypes } from "@checkstack/dashboards-common";
import { removeDashboardsOfDeletedSystem, rewriteReplacedRoles } from "./boot-lifecycle";

function recorder() {
  const calls: { id: string; payload: unknown }[] = [];
  const callTx: unknown[] = [];
  const emitHook = (async ({
    hook,
    payload,
    tx,
  }: {
    hook: { id: string };
    payload: unknown;
    tx?: unknown;
  }) => {
    calls.push({ id: hook.id, payload });
    callTx.push(tx);
  }) as unknown as EmitHookFn;
  return { calls, callTx, emitHook };
}

/**
 * A fake service whose `inTransaction` hands `run` a recorded tx and the
 * (fake) store itself, tracking which tx each write ran in and how each
 * transaction ended.
 */
function transactional<S extends Record<string, (...args: never[]) => Promise<string[]>>>(
  writes: S,
) {
  let activeTx: { name: string } | undefined;
  const outcomes: ("committed" | "rolled-back")[] = [];
  const writeTx: { op: string; tx: unknown }[] = [];
  const store: Record<string, unknown> = {};
  for (const [op, fn] of Object.entries(writes)) {
    store[op] = async (...args: never[]) => {
      writeTx.push({ op, tx: activeTx });
      return (fn as (...a: never[]) => Promise<string[]>)(...args);
    };
  }
  const service = {
    ...store,
    inTransaction: async ({
      run,
    }: {
      run: (a: { tx: unknown; store: unknown }) => Promise<unknown>;
    }) => {
      const tx = { name: `tx${outcomes.length + 1}` };
      activeTx = tx;
      try {
        const result = await run({ tx, store: service });
        outcomes.push("committed");
        return result;
      } catch (error) {
        outcomes.push("rolled-back");
        throw error;
      } finally {
        activeTx = undefined;
      }
    },
  };
  return { service: service as never, outcomes, writeTx };
}
const logger = { info: () => {}, warn: () => {}, debug: () => {} };
const type = dashboardsResourceTypes.dashboard;

describe("dashboards boot-time lifecycle emissions", () => {
  it("a deleted system's dashboards are announced as deleted", async () => {
    const { calls, callTx, emitHook } = recorder();
    const { service, writeTx, outcomes } = transactional({
      deleteForSystem: async () => ["d1", "d2"],
    });
    await removeDashboardsOfDeletedSystem({
      service,
      systemId: "s1",
      emitHook,
      logger,
    });
    expect(calls).toEqual([
      { id: "core.resource.deleted", payload: { resourceType: type, ids: ["d1", "d2"] } },
    ]);
    // Recorded through the SAME transaction the delete ran in.
    expect(writeTx[0]?.tx).toBeDefined();
    expect(callTx[0]).toBe(writeTx[0]?.tx);
    expect(outcomes).toEqual(["committed"]);
  });

  it("a failing emission rolls the cascade's transaction back", async () => {
    const failing = (async () => {
      throw new Error("outbox insert failed");
    }) as unknown as EmitHookFn;
    const { service, outcomes } = transactional({ deleteForSystem: async () => ["d1"] });
    await expect(
      removeDashboardsOfDeletedSystem({ service, systemId: "s1", emitHook: failing, logger }),
    ).rejects.toThrow("outbox insert failed");
    expect(outcomes).toEqual(["rolled-back"]);
  });

  it("a deleted system without dashboards announces nothing", async () => {
    const { calls, emitHook } = recorder();
    await removeDashboardsOfDeletedSystem({
      service: transactional({ deleteForSystem: async () => [] }).service,
      systemId: "s1",
      emitHook,
      logger,
    });
    expect(calls).toEqual([]);
  });

  it("a role rewrite announces updated with visibleRoleIds, per role pair", async () => {
    const { calls, callTx, emitHook } = recorder();
    const { service, writeTx, outcomes } = transactional({
      replaceVisibleRole: async ({ fromRoleId }: { fromRoleId: string }) =>
        fromRoleId === "users" ? ["d1"] : [],
    });
    await rewriteReplacedRoles({
      service,
      auth: {
        getReplacedRoles: async () => [
          { fromRoleId: "users", toRoleId: "viewer" },
          { fromRoleId: "other", toRoleId: "viewer" },
        ],
      },
      emitHook,
      logger,
    });
    expect(calls).toEqual([
      {
        id: "core.resource.updated",
        payload: { resourceType: type, ids: ["d1"], changedFields: ["visibleRoleIds"] },
      },
    ]);
    // One transaction per role pair; the emission used the rewrite's tx.
    expect(outcomes).toEqual(["committed", "committed"]);
    expect(callTx[0]).toBe(writeTx[0]?.tx);
  });

  it("a failed role read emits nothing and asks for another attempt", async () => {
    const { calls, emitHook } = recorder();
    const run = rewriteReplacedRoles({
      service: transactional({ replaceVisibleRole: async () => ["d1"] }).service,
      auth: { getReplacedRoles: async () => { throw new Error("down"); } },
      emitHook,
      logger,
    });
    await expect(run).rejects.toThrow("down");
    expect(calls).toEqual([]);
  });

  it("a role rewrite whose emission fails rolls back and surfaces the failure", async () => {
    const failing = (async () => {
      throw new Error("outbox insert failed");
    }) as unknown as EmitHookFn;
    const { service, outcomes } = transactional({ replaceVisibleRole: async () => ["d1"] });
    await expect(
      rewriteReplacedRoles({
        service,
        auth: { getReplacedRoles: async () => [{ fromRoleId: "users", toRoleId: "viewer" }] },
        emitHook: failing,
        logger,
      }),
    ).rejects.toThrow("outbox insert failed");
    expect(outcomes).toEqual(["rolled-back"]);
  });
});
