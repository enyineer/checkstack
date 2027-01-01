import { z } from "zod";
import { describe, expect, it } from "bun:test";
import { defineHook, type Hook } from "@checkstack/common";
import { SYSTEM_SITUATION_CHANGED } from "@checkstack/catalog-common";
import { subscribeSystemHubChangeHooks } from "./change-hooks";
import { defineSystemHubChangeHook } from "@checkstack/catalog-backend-api";

describe("subscribeSystemHubChangeHooks", () => {
  it("re-emits one situation signal per named system, in work-queue mode", async () => {
    const hook = defineHook({ plugin: { pluginId: "incident" }, id: "updated", payload: z.custom<{ systemIds: string[] }>() });
    const listeners = new Map<string, (payload: unknown) => Promise<void>>();
    const options: unknown[] = [];
    const broadcasts: unknown[] = [];

    subscribeSystemHubChangeHooks({
      contributors: [
        {
          pluginId: "incident",
          contributor: {
            id: "incident",
            label: "incident",
            feedsReach: false,
            access: { kind: "delegated" },
            changeHooks: [
              defineSystemHubChangeHook({
                hook,
                systemIds: (payload) => payload.systemIds,
              }),
            ],
          },
        },
      ],
      onHook: (({
        hook: h,
        listener,
        options: opts,
      }: {
        hook: { id: string };
        listener: unknown;
        options?: unknown;
      }) => {
        listeners.set(h.id, listener as (payload: unknown) => Promise<void>);
        options.push(opts);
        return { unsubscribe: async () => {} } as never;
      }) as never,
      signalService: {
        broadcast: async ({ signal, payload }) => {
          broadcasts.push({ id: signal.id, payload });
        },
      },
      logger: { warn: () => {} },
    });

    expect(options[0]).toMatchObject({ mode: "work-queue" });
    await listeners.get("incident.updated")?.({ systemIds: ["a", "b", "a"] });
    expect(broadcasts).toEqual([
      { id: SYSTEM_SITUATION_CHANGED.id, payload: { systemId: "a", sourceId: "incident" } },
      { id: SYSTEM_SITUATION_CHANGED.id, payload: { systemId: "b", sourceId: "incident" } },
    ]);
  });

  it("a failed broadcast is logged, not thrown", async () => {
    const hook = defineHook({ plugin: { pluginId: "x" }, id: "changed", payload: z.custom<{ systemId: string }>() });
    let listener: ((payload: { systemId: string }) => Promise<void>) | undefined;
    const warnings: string[] = [];
    subscribeSystemHubChangeHooks({
      contributors: [
        {
          pluginId: "x",
          contributor: {
            id: "x",
            label: "x",
            feedsReach: false,
            access: { kind: "delegated" },
            changeHooks: [
              defineSystemHubChangeHook({ hook, systemIds: (p) => [p.systemId] }),
            ],
          },
        },
      ],
      onHook: ({ hook: _h, listener: l }) => {
        listener = l as typeof listener;
        return { unsubscribe: async () => {} } as never;
      },
      signalService: {
        broadcast: async () => {
          throw new Error("redis down");
        },
      },
      logger: { warn: (msg: string) => warnings.push(msg) },
    });
    await listener?.({ systemId: "s1" });
    expect(warnings).toHaveLength(1);
  });
});
