import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { createEndpointService, endpointState } from "./endpoint-service";
import type { EndpointStore } from "./endpoint-store";
import { createFakeRecorder, endpointRow, pushConfig } from "./test-support";
import { hashPushToken } from "./token";

const NOW = new Date("2025-01-01T12:00:00Z");
const slice = { configurationId: "cfg-1", systemId: "sys-1", environmentId: null };

describe("endpointState", () => {
  const at = (iso: string) => new Date(iso);
  it("covers every state", () => {
    expect(endpointState({ row: undefined, now: NOW })).toBe("no-endpoint");
    expect(endpointState({ row: endpointRow({ nextDeadline: at("2025-01-01T13:00:00Z") }), now: NOW })).toBe("waiting");
    expect(
      endpointState({
        row: endpointRow({ lastPingAt: at("2025-01-01T11:30:00Z"), lastPingStatus: "ok", nextDeadline: at("2025-01-01T13:00:00Z") }),
        now: NOW,
      }),
    ).toBe("ok");
    expect(
      endpointState({
        row: endpointRow({ lastPingAt: at("2025-01-01T11:30:00Z"), lastPingStatus: "fail", nextDeadline: at("2025-01-01T13:00:00Z") }),
        now: NOW,
      }),
    ).toBe("failed");
    expect(
      endpointState({
        row: endpointRow({ lastStartAt: at("2025-01-01T11:59:00Z"), nextDeadline: at("2025-01-01T13:00:00Z") }),
        now: NOW,
      }),
    ).toBe("running");
  });

  it("is late once the deadline passed, and stays late after the sweeper moved on until a call arrives", () => {
    expect(endpointState({ row: endpointRow({ nextDeadline: at("2025-01-01T11:00:00Z") }), now: NOW })).toBe("late");
    const missed = endpointRow({
      lastPingAt: at("2025-01-01T09:00:00Z"),
      lastPingStatus: "ok",
      missedFor: at("2025-01-01T11:05:00Z"),
      nextDeadline: at("2025-01-01T12:05:00Z"),
    });
    expect(endpointState({ row: missed, now: NOW })).toBe("late");
    // A call after the miss recovers it.
    expect(
      endpointState({ row: { ...missed, lastPingAt: at("2025-01-01T11:50:00Z") }, now: NOW }),
    ).toBe("ok");
  });
});

function fakeStore() {
  const created: Array<{ tokenHash: string; deadline: Date | null }> = [];
  let existing = false;
  const rows = new Map<string, ReturnType<typeof endpointRow>>();
  const store = {
    dbNow: async () => NOW,
    listForAssignment: async () => [...rows.values()],
    create: async ({ tokenHash, deadline }: { tokenHash: string; deadline: Date | null }) => {
      if (existing) return false;
      existing = true;
      created.push({ tokenHash, deadline });
      rows.set("ep", endpointRow({ tokenHash, nextDeadline: deadline }));
      return true;
    },
    rotate: async () => existing,
    remove: async () => {
      existing = false;
      rows.clear();
    },
  } as unknown as EndpointStore;
  return { store, created };
}

describe("the endpoint service", () => {
  const logger = createMockLogger() as never;

  it("creates an endpoint: returns the token ONCE, stores only its hash, and WAITS for the first ping", async () => {
    const { store, created } = fakeStore();
    const service = createEndpointService({ store, recorder: createFakeRecorder(), logger });
    const revealed = await service.create({ slice });
    expect(revealed.token).toHaveLength(22);
    expect(revealed.path).toBe(`/api/push/${revealed.token}`);
    expect(created).toHaveLength(1);
    expect(created[0]!.tokenHash).toBe(hashPushToken({ token: revealed.token }));
    expect(JSON.stringify(created)).not.toContain(revealed.token);
    // Nothing is overdue before the first call.
    expect(created[0]!.deadline).toBeNull();
    const [row] = (await service.list({ configurationId: "cfg-1", systemId: "sys-1" })).endpoints;
    expect(row).toMatchObject({ hasToken: true, state: "waiting", nextDeadline: null });
  });

  it("starts the clock at creation only when the check opts in", async () => {
    const { store, created } = fakeStore();
    const service = createEndpointService({
      store,
      recorder: createFakeRecorder({ config: pushConfig({ alertBeforeFirstPing: true }) }),
      logger,
    });
    await service.create({ slice });
    // 60 minutes + 5 minutes grace from "now".
    expect(created[0]!.deadline).toEqual(new Date("2025-01-01T13:05:00Z"));
  });

  it("starts a cron endpoint at the next occurrence plus grace", async () => {
    const { store, created } = fakeStore();
    const service = createEndpointService({
      store,
      recorder: createFakeRecorder({
        config: pushConfig({
          schedule: "cron",
          cron: "0 14 * * *",
          timezone: "UTC",
          alertBeforeFirstPing: true,
        }),
      }),
      logger,
    });
    await service.create({ slice });
    expect(created[0]!.deadline).toEqual(new Date("2025-01-01T14:05:00Z"));
  });

  it("refuses a second endpoint for the slice, and rotating a slice that has none", async () => {
    const { store } = fakeStore();
    const service = createEndpointService({ store, recorder: createFakeRecorder(), logger });
    await expect(service.rotate({ slice })).rejects.toThrow("no URL yet");
    await service.create({ slice });
    await expect(service.create({ slice })).rejects.toThrow("already has a URL");
  });

  it("refuses a slice that is not assigned", async () => {
    const { store } = fakeStore();
    const recorder = createFakeRecorder();
    recorder.state = { kind: "unassigned" };
    const service = createEndpointService({ store, recorder, logger });
    await expect(service.create({ slice })).rejects.toThrow("not assigned");
    await expect(service.rotate({ slice })).rejects.toThrow("not assigned");
  });

  it("lists one entry per slice and NEVER a token or its hash", async () => {
    const { store } = fakeStore();
    const service = createEndpointService({ store, recorder: createFakeRecorder(), logger });
    const before = await service.list({ configurationId: "cfg-1", systemId: "sys-1" });
    expect(before.endpoints).toHaveLength(1);
    expect(before.endpoints[0]).toMatchObject({ hasToken: false, state: "no-endpoint" });

    const revealed = await service.create({ slice });
    const after = await service.list({ configurationId: "cfg-1", systemId: "sys-1" });
    expect(after.endpoints[0]).toMatchObject({ hasToken: true, state: "waiting" });
    const wire = JSON.stringify(after);
    expect(wire).not.toContain(revealed.token);
    expect(wire).not.toContain(hashPushToken({ token: revealed.token }));
    expect(wire).not.toContain("tokenHash");
  });

  it("says when the check is not a push check on the system", async () => {
    const { store } = fakeStore();
    const recorder = createFakeRecorder();
    recorder.listSlices = async () => undefined;
    const service = createEndpointService({ store, recorder, logger });
    await expect(service.list({ configurationId: "cfg-1", systemId: "sys-1" })).rejects.toThrow("not a push check");
  });

  it("reports whether start pings are expected, for the snippets", async () => {
    const { store } = fakeStore();
    const service = createEndpointService({
      store,
      recorder: createFakeRecorder({ config: pushConfig({ expectStartPing: true }) }),
      logger,
    });
    expect((await service.list({ configurationId: "cfg-1", systemId: "sys-1" })).expectStartPing).toBe(true);
  });
});
