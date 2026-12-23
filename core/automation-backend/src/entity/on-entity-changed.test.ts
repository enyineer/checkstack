import { describe, it, expect } from "bun:test";
import { SYSTEM_ACTOR } from "@checkstack/common";
import { type HookEventMeta } from "@checkstack/backend-api";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import type { EntityChanged } from "@checkstack/automation-common";

import {
  createEntityChangedSubscriptions,
  type OnHookFn,
} from "./on-entity-changed";
import { ENTITY_CHANGED_HOOK } from "./hook";

const noopLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as unknown as Parameters<
  ReturnType<typeof createEntityChangedSubscriptions>["wire"]
>[0]["logger"];

/**
 * A fake `onHook` that records each subscription with its options and lets
 * a test emit a payload to the matching hook id.
 */
function fakeOnHook() {
  const subs: Array<{
    hookId: string;
    listener: (payload: unknown, meta?: HookEventMeta) => Promise<void>;
    options: unknown;
    active: boolean;
  }> = [];
  const onHook = (({ hook, listener, options }) => {
    const entry = {
      hookId: hook.id,
      listener: listener as (
        payload: unknown,
        meta?: HookEventMeta,
      ) => Promise<void>,
      options,
      active: true,
    };
    subs.push(entry);
    return async () => {
      entry.active = false;
    };
  }) as OnHookFn;
  const emit = async (payload: EntityChanged) => {
    for (const s of subs) {
      if (s.active && s.hookId === ENTITY_CHANGED_HOOK.id) {
        await s.listener(payload, { actor: SYSTEM_ACTOR });
      }
    }
  };
  return { onHook, subs, emit };
}

function change(overrides: Partial<EntityChanged> = {}): EntityChanged {
  return {
    kind: "health",
    id: "sys-1",
    prev: { status: "healthy" },
    next: { status: "degraded" },
    delta: { status: "degraded" },
    changedFields: ["status"],
    actor: SYSTEM_ACTOR,
    occurredAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("onEntityChanged", () => {
  it("delivers matching-kind changes to the handler after wiring", async () => {
    const svc = createEntityChangedSubscriptions();
    const got: EntityChanged[] = [];
    svc.onEntityChanged({ kind: "health", handler: (c) => void got.push(c), delivery: { mode: "broadcast" } });

    const fake = fakeOnHook();
    svc.wire({ onHook: fake.onHook, logger: noopLogger });

    await fake.emit(change());
    expect(got).toHaveLength(1);
    expect(got[0]?.id).toBe("sys-1");
    expect(got[0]?.delta).toEqual({ status: "degraded" });
  });

  it("filters out changes of a different kind", async () => {
    const svc = createEntityChangedSubscriptions();
    const got: EntityChanged[] = [];
    svc.onEntityChanged({ kind: "incident", handler: (c) => void got.push(c), delivery: { mode: "broadcast" } });
    const fake = fakeOnHook();
    svc.wire({ onHook: fake.onHook, logger: noopLogger });

    await fake.emit(change({ kind: "health" }));
    expect(got).toHaveLength(0);
  });

  it("broadcasts when asked to", () => {
    const svc = createEntityChangedSubscriptions();
    svc.onEntityChanged({
      kind: "health",
      handler: () => {},
      delivery: { mode: "broadcast" },
    });
    const fake = fakeOnHook();
    svc.wire({ onHook: fake.onHook, logger: noopLogger });
    expect(fake.subs[0]?.options).toEqual({ mode: "broadcast" });
  });

  it("honours work-queue delivery with a worker group", () => {
    const svc = createEntityChangedSubscriptions();
    svc.onEntityChanged({
      kind: "incident",
      handler: () => {},
      delivery: { mode: "work-queue", workerGroup: "slo-react", staleAfterSeconds: "never", maxRetries: 2 },
    });
    const fake = fakeOnHook();
    svc.wire({ onHook: fake.onHook, logger: noopLogger });
    expect(fake.subs[0]?.options).toEqual({
      mode: "work-queue",
      workerGroup: "automation.slo-react", staleAfterSeconds: "never",
      maxRetries: 2,
    });
  });

  // Regression (CI startup error): healthcheck and push both subscribed with
  // workerGroup "system-cleanup"; every subscription goes through automation's
  // one onHook, so the event bus rejected the second as a duplicate and push
  // never cleaned up a deleted system's endpoints.
  it("namespaces a worker group by the subscribing plugin", () => {
    const svc = createEntityChangedSubscriptions();
    for (const pluginId of ["healthcheck", "healthcheck-push"]) {
      svc.forPlugin({ owner: { pluginId } }).onEntityChanged({
        kind: "catalog.system",
        handler: () => {},
        delivery: { mode: "work-queue", workerGroup: "system-cleanup", staleAfterSeconds: "never" },
      });
    }
    const fake = fakeOnHook();
    svc.wire({ onHook: fake.onHook, logger: noopLogger });
    const groups = fake.subs.map((sub) => (sub.options as { workerGroup: string }).workerGroup);
    expect(groups).toEqual(["healthcheck.system-cleanup", "healthcheck-push.system-cleanup"]);
    expect(new Set(groups).size).toBe(groups.length);
  });

  it("hands a work-queue failure to the queue, so it is retried", async () => {
    const svc = createEntityChangedSubscriptions();
    svc.onEntityChanged({
      kind: "health",
      handler: () => {
        throw new Error("boom");
      },
      delivery: { mode: "work-queue", workerGroup: "g", staleAfterSeconds: "never" },
    });
    const fake = fakeOnHook();
    svc.wire({ onHook: fake.onHook, logger: noopLogger });
    await expect(fake.emit(change())).rejects.toThrow("boom");
  });

  it("rejects work-queue delivery without a worker group", () => {
    const svc = createEntityChangedSubscriptions();
    expect(() =>
      svc.onEntityChanged({
        kind: "incident",
        handler: () => {},
        // @ts-expect-error — intentionally omit the required workerGroup
        delivery: { mode: "work-queue" },
      }),
    ).toThrow(/workerGroup/);
  });

  it("rejects an empty kind", () => {
    const svc = createEntityChangedSubscriptions();
    expect(() =>
      svc.onEntityChanged({ kind: "  ", handler: () => {}, delivery: { mode: "broadcast" } }),
    ).toThrow(/kind/);
  });

  it("buffers a subscription registered before wiring", async () => {
    const svc = createEntityChangedSubscriptions();
    const got: EntityChanged[] = [];
    // Register BEFORE wire().
    svc.onEntityChanged({ kind: "health", handler: (c) => void got.push(c), delivery: { mode: "broadcast" } });
    const fake = fakeOnHook();
    // No subscription wired yet.
    expect(fake.subs).toHaveLength(0);
    svc.wire({ onHook: fake.onHook, logger: noopLogger });
    expect(fake.subs).toHaveLength(1);
    await fake.emit(change());
    expect(got).toHaveLength(1);
  });

  it("stops delivering after unsubscribe", async () => {
    const svc = createEntityChangedSubscriptions();
    const got: EntityChanged[] = [];
    const unsub = svc.onEntityChanged({
      kind: "health",
      handler: (c) => void got.push(c),
      delivery: { mode: "broadcast" },
    });
    const fake = fakeOnHook();
    svc.wire({ onHook: fake.onHook, logger: noopLogger });
    await fake.emit(change());
    await unsub();
    await fake.emit(change());
    expect(got).toHaveLength(1);
  });

  it("isolates a throwing handler", async () => {
    const svc = createEntityChangedSubscriptions();
    let secondRan = false;
    svc.onEntityChanged({
      kind: "health",
      handler: () => {
        throw new Error("boom");
      },
      delivery: { mode: "broadcast" },
    });
    svc.onEntityChanged({
      kind: "health",
      handler: () => {
        secondRan = true;
      },
      delivery: { mode: "broadcast" },
    });
    const fake = fakeOnHook();
    svc.wire({ onHook: fake.onHook, logger: noopLogger });
    await fake.emit(change());
    expect(secondRan).toBe(true);
  });
});

describe("onEntityChanged ownership", () => {
  it("unsubscribes an uninstalled plugin's handlers, leaving others", async () => {
    const svc = createEntityChangedSubscriptions();
    const goneGot: EntityChanged[] = [];
    const keptGot: EntityChanged[] = [];
    svc
      .forPlugin({ owner: { pluginId: "subscriber-uninstalled" } })
      .onEntityChanged({
        kind: "health",
        handler: (c) => void goneGot.push(c),
        delivery: { mode: "broadcast" },
      });
    svc.forPlugin({ owner: { pluginId: "subscriber-kept" } }).onEntityChanged({
      kind: "health",
      handler: (c) => void keptGot.push(c),
      delivery: { mode: "broadcast" },
    });
    const fake = fakeOnHook();
    svc.wire({ onHook: fake.onHook, logger: noopLogger });

    unregisterAllRegistriesByOwner({ pluginId: "subscriber-uninstalled" });
    await fake.emit(change());

    expect(goneGot).toHaveLength(0);
    expect(keptGot).toHaveLength(1);
  });
});
