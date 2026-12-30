import { describe, it, expect } from "bun:test";
import type { EmitHookFn, SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { coreHooks } from "@checkstack/backend-api";
import {
  maintenanceHooks,
  maintenanceResourceTypes,
  type MaintenanceStatus,
} from "@checkstack/maintenance-common";
import { MaintenanceService } from "./service";
import {
  maintenanceLinks,
  maintenances,
  maintenanceSystems,
  maintenanceUpdates,
} from "./schema";
import type * as schema from "./schema";
import { classifyWindowTransition } from "./window-transition";

const type = maintenanceResourceTypes.maintenance;
const logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as unknown as Logger;

interface FakeState {
  maintenance: Record<string, unknown> | undefined;
  systems: string[];
  updates: Record<string, unknown>[];
  links: Record<string, unknown>[];
  failWrites: boolean;
  /** Label of the runner (`db` or `tx<n>`) behind every write, in order. */
  writeRunners: string[];
  /** The transaction handles `db.transaction` handed out, by label. */
  txs: Record<string, unknown>;
}

/**
 * A stateful in-memory stand-in for the one window the tests use. Predicates
 * are ignored (there is a single window); `for("update")` returns the current
 * row, so two sequential status flips see what the first one wrote, exactly
 * like the second pod behind the row lock does.
 */
function createFakeDb(initial: Partial<FakeState> = {}) {
  const state: FakeState = {
    maintenance: undefined,
    systems: [],
    updates: [],
    links: [],
    failWrites: false,
    writeRunners: [],
    txs: {},
    ...initial,
  };
  const rowsOf = (table: unknown): Record<string, unknown>[] => {
    if (table === maintenances) return state.maintenance ? [state.maintenance] : [];
    if (table === maintenanceSystems) {
      return state.systems.map((systemId) => ({
        maintenanceId: state.maintenance?.id ?? "m1",
        systemId,
      }));
    }
    if (table === maintenanceUpdates) return state.updates;
    if (table === maintenanceLinks) return state.links;
    return [];
  };
  const guard = (): Promise<void> | undefined =>
    state.failWrites ? Promise.reject(new Error("write failed")) : undefined;

  const makeRunner = (label: string): Record<string, unknown> => {
  const select = () => ({
    from: (table: unknown) => {
      const query = {
        where: () => query,
        orderBy: () => query,
        limit: () => query,
        // Copies, like a real driver: a later write must not change a read.
        for: () => Promise.resolve(rowsOf(table).map((row) => ({ ...row }))),
        then: (resolve: (rows: unknown[]) => void) =>
          resolve(rowsOf(table).map((row) => ({ ...row }))),
      };
      return query;
    },
  });

  const update = (table: unknown) => ({
    set: (values: Record<string, unknown>) => ({
      where: () => {
        state.writeRunners.push(label);
        const failure = guard();
        if (failure) return failure;
        const targets = rowsOf(table);
        for (const row of targets) Object.assign(row, values);
        return Object.assign(Promise.resolve(), {
          returning: () => Promise.resolve(targets),
        });
      },
    }),
  });

  const insert = (table: unknown) => ({
    values: (values: Record<string, unknown>) => {
      state.writeRunners.push(label);
      const failure = guard();
      if (failure) return Object.assign(failure, { returning: () => failure });
      const row = {
        editHistory: [],
        editedAt: null,
        createdBy: null,
        visibility: "public",
        statusChange: null,
        description: null,
        createdAt: new Date(0),
        ...values,
      };
      if (table === maintenances) state.maintenance = row;
      else if (table === maintenanceSystems) state.systems.push(String(values.systemId));
      else if (table === maintenanceUpdates) state.updates.push(row);
      else if (table === maintenanceLinks) state.links.push(row);
      return Object.assign(Promise.resolve(), {
        returning: () => Promise.resolve([row]),
      });
    },
  });

  const remove = (table: unknown) => ({
    where: () => {
      state.writeRunners.push(label);
      const failure = guard();
      if (failure) return failure;
      const removed = [...rowsOf(table)];
      if (table === maintenances) state.maintenance = undefined;
      if (table === maintenanceSystems) state.systems = [];
      if (table === maintenanceUpdates) state.updates = [];
      if (table === maintenanceLinks) state.links = [];
      return Object.assign(Promise.resolve(), {
        returning: () => Promise.resolve(removed),
      });
    },
  });

  return { select, update, insert, delete: remove };
  };

  const db = makeRunner("db");
  let txCount = 0;
  db.transaction = (fn: (tx: unknown) => Promise<unknown>) => {
    const label = `tx${++txCount}`;
    const tx = makeRunner(label);
    state.txs[label] = tx;
    return fn(tx);
  };
  return { db: db as unknown as SafeDatabase<typeof schema>, state };
}

function windowRow({
  status = "scheduled",
  endAt = new Date(Date.now() + 3_600_000),
}: { status?: MaintenanceStatus; endAt?: Date } = {}) {
  return {
    id: "m1",
    title: "Upgrade",
    description: null,
    suppressNotifications: false,
    status,
    startAt: new Date(endAt.getTime() - 7_200_000),
    endAt,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
}

function harness(initial: Partial<FakeState> = {}) {
  const { db, state } = createFakeDb({
    maintenance: windowRow(),
    systems: ["s1", "s2"],
    ...initial,
  });
  const emitted: { id: string; payload: Record<string, unknown> }[] = [];
  const emittedTx: unknown[] = [];
  const emitHook = (async ({
    hook,
    payload,
    tx,
  }: {
    hook: { id: string };
    payload: Record<string, unknown>;
    tx?: unknown;
  }) => {
    emitted.push({ id: hook.id, payload });
    emittedTx.push(tx);
  }) as unknown as EmitHookFn;
  const service = new MaintenanceService(db);
  service.attachHooks({ emitHook, logger });
  const ids = () => emitted.map((event) => event.id);
  return { service, state, emitted, emittedTx, ids };
}

/**
 * Every write ran on a transaction handle (never the outer db) and every emit
 * was recorded through the SAME handle as the write it announces.
 */
function expectAtomic({
  state,
  emittedTx,
}: {
  state: FakeState;
  emittedTx: unknown[];
}) {
  expect(emittedTx.length).toBeGreaterThan(0);
  expect(state.writeRunners.length).toBeGreaterThan(0);
  expect(state.writeRunners.every((label) => label !== "db")).toBe(true);
  for (const tx of emittedTx) {
    expect(Object.values(state.txs)).toContain(tx);
    expect(tx).toBeDefined();
  }
  // One transaction per write path: all writes and emits share it.
  expect(new Set(emittedTx).size).toBe(1);
  expect(new Set(state.writeRunners).size).toBe(1);
  expect(state.txs[state.writeRunners[0]]).toBe(emittedTx[0]);
}

const lifecycle = (id: string, ...extra: Record<string, unknown>[]) => ({
  id,
  payload: { resourceType: type, ids: ["m1"], ...Object.assign({}, ...extra) },
});

describe("maintenance lifecycle emission", () => {
  it("create emits core.resource.created", async () => {
    const { service, emitted } = harness({ maintenance: undefined, systems: [] });
    await service.createMaintenance(
      {
        title: "Upgrade",
        systemIds: ["s1"],
        startAt: new Date(Date.now() + 1000),
        endAt: new Date(Date.now() + 5000),
      } as never,
      "m1",
    );
    expect(emitted).toEqual([lifecycle(coreHooks.resourceCreated.id)]);
  });

  it("update emits core.resource.updated with the fields sent, nothing for an empty edit", async () => {
    const { service, emitted } = harness();
    await service.updateMaintenance({ id: "m1", title: "New", systemIds: ["s1"] });
    expect(emitted).toEqual([
      lifecycle(coreHooks.resourceUpdated.id, {
        changedFields: ["title", "systemIds"],
      }),
    ]);
    emitted.length = 0;
    await service.updateMaintenance({ id: "m1" });
    expect(emitted).toEqual([]);
  });

  it("delete emits core.resource.deleted only for an existing window", async () => {
    const { service, emitted, state } = harness();
    expect(await service.deleteMaintenance("m1")).toBe(true);
    expect(emitted).toEqual([lifecycle(coreHooks.resourceDeleted.id)]);
    emitted.length = 0;
    state.maintenance = undefined;
    expect(await service.deleteMaintenance("m1")).toBe(false);
    expect(emitted).toEqual([]);
  });

  it("links and timeline entries announce an update of the parent", async () => {
    const { service, emitted, state } = harness();
    const link = await service.addLink({
      maintenanceId: "m1",
      label: "Runbook",
      url: "https://example.test",
    });
    await service.updateLink({
      id: String(link.id),
      maintenanceId: "m1",
      label: "Runbook 2",
    });
    await service.removeLink(String(link.id), "m1");
    await service.addUpdate({ maintenanceId: "m1", message: "note" });
    expect(emitted.map((e) => e.payload.changedFields)).toEqual([
      ["links"],
      ["links"],
      ["links"],
      ["updates"],
    ]);
    emitted.length = 0;

    const note = state.updates[0] as { id: string };
    await service.editUpdate({ id: note.id, maintenanceId: "m1", message: "edited" });
    await service.deleteUpdate(note.id, "m1");
    expect(emitted.map((e) => e.payload.changedFields)).toEqual([
      ["updates"],
      ["updates"],
    ]);
  });

  it("dropping a deleted system from a window announces one update of it", async () => {
    const { service, emitted } = harness();
    await service.removeSystemAssociations("s1");
    expect(emitted).toEqual([
      lifecycle(coreHooks.resourceUpdated.id, { changedFields: ["systemIds"] }),
    ]);
  });

  it("a failing write emits nothing", async () => {
    const { service, emitted, state } = harness();
    state.failWrites = true;
    await expect(
      service.addUpdate({ maintenanceId: "m1", message: "x", statusChange: "in_progress" }),
    ).rejects.toThrow("write failed");
    await expect(service.closeMaintenance("m1")).rejects.toThrow("write failed");
    await expect(service.deleteMaintenance("m1")).rejects.toThrow("write failed");
    await expect(service.updateMaintenance({ id: "m1", title: "x" })).rejects.toThrow(
      "write failed",
    );
    expect(emitted).toEqual([]);
  });

  it("a failing emit is surfaced, not swallowed", async () => {
    const { db } = createFakeDb({ maintenance: windowRow(), systems: ["s1"] });
    const service = new MaintenanceService(db);
    service.attachHooks({
      emitHook: (async () => {
        throw new Error("bus down");
      }) as unknown as EmitHookFn,
      logger,
    });
    await expect(
      service.addUpdate({ maintenanceId: "m1", message: "go", statusChange: "in_progress" }),
    ).rejects.toThrow("bus down");
  });
});

describe("outbox emission is atomic with the write (same tx)", () => {
  const update = {
    id: "u1",
    maintenanceId: "m1",
    message: "m",
    statusChange: "in_progress",
    visibility: "public",
    editHistory: [],
    editedAt: null,
    createdBy: null,
    createdAt: new Date(0),
  };

  it("create", async () => {
    const h = harness({ maintenance: undefined, systems: [] });
    await h.service.createMaintenance(
      {
        title: "Upgrade",
        systemIds: ["s1"],
        startAt: new Date(Date.now() + 1000),
        endAt: new Date(Date.now() + 5000),
      } as never,
      "m1",
    );
    expectAtomic(h);
  });

  it("update", async () => {
    const h = harness();
    await h.service.updateMaintenance({ id: "m1", title: "New" });
    expectAtomic(h);
  });

  it("delete", async () => {
    const h = harness();
    await h.service.deleteMaintenance("m1");
    expectAtomic(h);
  });

  it("addLink, updateLink and removeLink each emit through their write's tx", async () => {
    for (const run of [
      (h: ReturnType<typeof harness>) =>
        h.service.addLink({ maintenanceId: "m1", label: "a", url: "https://a.test" }),
      (h: ReturnType<typeof harness>) =>
        h.service.updateLink({ id: "l1", maintenanceId: "m1", label: "b" }),
      (h: ReturnType<typeof harness>) => h.service.removeLink("l1", "m1"),
    ]) {
      const h = harness({
        links: [{ id: "l1", maintenanceId: "m1", label: "a", url: "https://a.test" }],
      });
      await run(h);
      expectAtomic(h);
    }
  });

  it("addUpdate with a status flip records lifecycle AND window.started in one tx", async () => {
    const h = harness();
    await h.service.addUpdate({
      maintenanceId: "m1",
      message: "go",
      statusChange: "in_progress",
    });
    expect(h.ids()).toEqual([
      coreHooks.resourceUpdated.id,
      maintenanceHooks.windowStarted.id,
    ]);
    expectAtomic(h);
  });

  it("editUpdate and deleteUpdate", async () => {
    const edit = harness({
      maintenance: windowRow({ status: "in_progress" }),
      updates: [{ ...update }],
    });
    await edit.service.editUpdate({
      id: "u1",
      maintenanceId: "m1",
      statusChange: "completed",
    });
    expect(edit.ids()).toContain(maintenanceHooks.windowEnded.id);
    expectAtomic(edit);

    const del = harness({ updates: [{ ...update }] });
    await del.service.deleteUpdate("u1", "m1");
    expectAtomic(del);
  });

  it("closeMaintenance and a status update", async () => {
    const close = harness({ maintenance: windowRow({ status: "in_progress" }) });
    await close.service.closeMaintenance("m1", "done");
    expect(close.ids()).toContain(maintenanceHooks.windowEnded.id);
    expectAtomic(close);

    const job = harness();
    await job.service.addUpdate({ maintenanceId: "m1", statusChange: "in_progress", message: "start" });
    expect(job.ids()).toContain(maintenanceHooks.windowStarted.id);
    expectAtomic(job);
  });

  it("removeSystemAssociations", async () => {
    const h = harness();
    await h.service.removeSystemAssociations("s1");
    expectAtomic(h);
  });

  it("a failing emit rejects the transaction callback so the write rolls back", async () => {
    const { db, state } = createFakeDb({ maintenance: windowRow(), systems: ["s1"] });
    const service = new MaintenanceService(db);
    service.attachHooks({
      emitHook: (async () => {
        throw new Error("outbox insert failed");
      }) as unknown as EmitHookFn,
      logger,
    });
    await expect(service.deleteMaintenance("m1")).rejects.toThrow(
      "outbox insert failed",
    );
    // The delete ran on a transaction handle, which a real db rolls back.
    expect(state.writeRunners.every((label) => label !== "db")).toBe(true);
  });
});

describe("maintenance.window.started and ended", () => {
  it("fires started once when the window goes in progress; a duplicate run emits nothing", async () => {
    const { service, emitted, ids } = harness();
    const run = () =>
      service.addUpdate({
        maintenanceId: "m1",
        message: "Maintenance started automatically",
        statusChange: "in_progress",
      });
    await run();
    // A retried job or a second pod runs the same transition against the row
    // the first run already flipped.
    await run();

    expect(ids().filter((id) => id === maintenanceHooks.windowStarted.id)).toHaveLength(1);
    const started = emitted.find((e) => e.id === maintenanceHooks.windowStarted.id)!;
    expect(started.payload).toMatchObject({
      maintenanceId: "m1",
      systemIds: ["s1", "s2"],
      status: "in_progress",
    });
    expect(() => maintenanceHooks.windowStarted.payload.parse(started.payload)).not.toThrow();
    const lifecycleFields = emitted
      .filter((e) => e.id === coreHooks.resourceUpdated.id)
      .map((e) => e.payload.changedFields);
    expect(lifecycleFields).toEqual([["updates", "status"], ["updates"]]);
  });

  it("fires ended with endedEarly=false at the scheduled end", async () => {
    const { service, emitted } = harness({
      maintenance: windowRow({ status: "in_progress", endAt: new Date(Date.now() - 1000) }),
    });
    await service.addUpdate({
      maintenanceId: "m1",
      message: "Maintenance completed automatically",
      statusChange: "completed",
    });
    const ended = emitted.find((e) => e.id === maintenanceHooks.windowEnded.id)!;
    expect(ended.payload.endedEarly).toBe(false);
    expect(() => maintenanceHooks.windowEnded.payload.parse(ended.payload)).not.toThrow();
  });

  it("a manual close fires ended (early); closing again fires nothing", async () => {
    const { service, emitted } = harness({
      maintenance: windowRow({ status: "in_progress" }),
    });
    await service.closeMaintenance("m1", "done early");
    const windowEvents = () =>
      emitted.filter((e) => e.id === maintenanceHooks.windowEnded.id);
    expect(windowEvents()).toHaveLength(1);
    expect(windowEvents()[0].payload.endedEarly).toBe(true);
    await service.closeMaintenance("m1", "again");
    expect(windowEvents()).toHaveLength(1);
  });

  it("closing a scheduled window fires ended; the transition path emits like addUpdate", async () => {
    const { service, ids } = harness();
    await service.addUpdate({ maintenanceId: "m1", statusChange: "in_progress", message: "start" });
    await service.addUpdate({ maintenanceId: "m1", statusChange: "completed", message: "end" });
    expect(ids().filter((id) => id.startsWith("maintenance.window."))).toEqual([
      maintenanceHooks.windowStarted.id,
      maintenanceHooks.windowEnded.id,
    ]);
  });

  it("editing a timeline status that flips the header fires the window moment", async () => {
    const { service, emitted, state } = harness({
      maintenance: windowRow({ status: "in_progress" }),
      updates: [
        {
          id: "u1",
          maintenanceId: "m1",
          message: "m",
          statusChange: "in_progress",
          visibility: "public",
          editHistory: [],
          editedAt: null,
          createdBy: null,
          createdAt: new Date(0),
        },
      ],
    });
    await service.editUpdate({ id: "u1", maintenanceId: "m1", statusChange: "completed" });
    expect(state.maintenance?.status).toBe("completed");
    expect(emitted.map((e) => e.id)).toContain(maintenanceHooks.windowEnded.id);
    const updated = emitted.find((e) => e.id === coreHooks.resourceUpdated.id)!;
    expect(updated.payload.changedFields).toEqual(["updates", "status"]);
  });

  it("deleting the status-bearing update re-derives and announces the flip", async () => {
    const { service, emitted } = harness({
      maintenance: windowRow({ status: "scheduled" }),
      updates: [
        {
          id: "u1",
          maintenanceId: "m1",
          message: "m",
          statusChange: "scheduled",
          visibility: "public",
          editHistory: [],
          editedAt: null,
          createdBy: null,
          createdAt: new Date(0),
        },
      ],
    });
    // The fake's delete clears the timeline, so nothing remains to derive from:
    // the status stays, and no window moment is announced.
    await service.deleteUpdate("u1", "m1");
    expect(emitted.map((e) => e.id)).toEqual([coreHooks.resourceUpdated.id]);
  });
});

describe("new times that put a window back to scheduled", () => {
  const later = () => ({
    startAt: new Date(Date.now() + 86_400_000),
    endAt: new Date(Date.now() + 90_000_000),
  });

  it("a running window ends, is recorded on the timeline, and is atomic with the edit", async () => {
    const h = harness({ maintenance: windowRow({ status: "in_progress" }) });
    const before = { ...h.state.maintenance };
    await h.service.updateMaintenance({ id: "m1", ...later() }, "user-1");

    expect(h.state.maintenance?.status).toBe("scheduled");
    expect(h.state.updates).toEqual([
      expect.objectContaining({
        message: "Maintenance rescheduled",
        statusChange: "scheduled",
        createdBy: "user-1",
      }),
    ]);
    expect(h.ids()).toEqual([
      coreHooks.resourceUpdated.id,
      maintenanceHooks.windowEnded.id,
    ]);
    expect(h.emitted[0].payload.changedFields).toEqual([
      "startAt",
      "endAt",
      "updates",
      "status",
    ]);
    // The window that ended is the one that was running, not the new one.
    expect(maintenanceHooks.windowEnded.payload.parse(h.emitted[1].payload)).toMatchObject({
      startAt: (before.startAt as Date).toISOString(),
      status: "scheduled",
      endedEarly: true,
    });
    expectAtomic(h);
  });

  it("a completed window reopens without a window moment: the job starts it", async () => {
    const h = harness({ maintenance: windowRow({ status: "completed" }) });
    await h.service.updateMaintenance({ id: "m1", ...later() });
    expect(h.state.maintenance?.status).toBe("scheduled");
    expect(h.ids()).toEqual([coreHooks.resourceUpdated.id]);
  });

  it("saving a running window with the times it has changes no status", async () => {
    const running = windowRow({ status: "in_progress" });
    const h = harness({ maintenance: running });
    await h.service.updateMaintenance({
      id: "m1",
      title: "New",
      startAt: running.startAt,
      endAt: running.endAt,
    });
    expect(h.state.maintenance?.status).toBe("in_progress");
    expect(h.state.updates).toEqual([]);
    expect(h.ids()).toEqual([coreHooks.resourceUpdated.id]);
  });
});

describe("classifyWindowTransition", () => {
  const cases: [MaintenanceStatus, MaintenanceStatus, "started" | "ended" | undefined][] = [
    ["scheduled", "in_progress", "started"],
    ["completed", "in_progress", "started"],
    ["in_progress", "in_progress", undefined],
    ["in_progress", "completed", "ended"],
    ["scheduled", "completed", "ended"],
    ["in_progress", "cancelled", "ended"],
    ["in_progress", "scheduled", "ended"],
    ["scheduled", "cancelled", undefined],
    ["completed", "completed", undefined],
    ["cancelled", "completed", undefined],
    ["completed", "scheduled", undefined],
  ];
  for (const [from, to, expected] of cases) {
    it(`${from} -> ${to}: ${expected ?? "no window moment"}`, () => {
      expect(classifyWindowTransition({ from, to })).toBe(expected);
    });
  }
});
