/** Setup-backed triggers: per automation, following changes, shared at shutdown. */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  Versioned,
  coreHooks,
  type HookListener,
} from "@checkstack/backend-api";
import { testPluginMetadata } from "@checkstack/common";
import {
  automationResourceTypes,
  type Automation,
} from "@checkstack/automation-common";
import { defineTrigger } from "@checkstack/automation-backend-api";
import { createMockLogger } from "@checkstack/test-utils-backend";
import type { AutomationStore } from "../automation-store";
import { createTriggerRegistry } from "../trigger-registry";
import { createActionRegistry } from "../action-registry";
import { makeDispatchDeps, makeRecordingAction, testPlugin } from "./test-fixtures";
import { setupTriggerSubscriptions, type OnHookFn } from "./trigger-subscriber";

const payloadSchema = z.object({ at: z.string() });

function harness() {
  const log: string[] = [];
  const fires = new Map<string, (payload: { at: string }) => Promise<void>>();
  const triggers = createTriggerRegistry();
  triggers.register(
    defineTrigger({
      id: "tide",
      label: "Tide",
      category: "Test",
      payloadSchema,
      config: new Versioned({
        version: 1,
        schema: z.object({ port: z.string().max(20).describe("Port") }),
      }),
      setup: async ({ config, identity, fire }) => {
        const name = `${identity.automationId}/${config.port}`;
        if (config.port === "closed") throw new Error("no tide here");
        log.push(`setup ${name}`);
        fires.set(identity.automationId, fire);
        return async ({ reason }) => {
          log.push(`${reason} ${name}`);
          fires.delete(identity.automationId);
        };
      },
    }),
    testPluginMetadata({ pluginId: "plug" }),
  );
  const actions = createActionRegistry();
  const rec = makeRecordingAction();
  actions.register(rec.definition, testPlugin);
  const { deps, runs } = makeDispatchDeps({ triggers, actions });

  const stored = new Map<string, Automation>();
  const put = (id: string, port: string, status: "enabled" | "disabled" = "enabled") =>
    stored.set(id, {
      id,
      name: id,
      status,
      definition: {
        name: id,
        triggers: [{ event: "plug.tide", config: { port } }],
        conditions: [],
        actions: [],
        mode: "parallel",
        max_runs: 10,
        concurrency_scope: "automation",
      },
      runAs: undefined,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as unknown as Automation);
  const automationStore = {
    getById: async (id: string) => stored.get(id),
    listEnabled: async () =>
      [...stored.values()].filter((entry) => entry.status === "enabled"),
    findEnabledByTriggerEvent: async () => [...stored.values()],
  } as unknown as AutomationStore;

  const listeners = new Map<string, HookListener<unknown>>();
  const onHook = (({ hook, listener }) => {
    listeners.set(hook.id, listener as HookListener<unknown>);
    return async () => {};
  }) as OnHookFn;
  const start = () =>
    setupTriggerSubscriptions({
      deps,
      onHook,
      automationStore,
      logger: createMockLogger(),
    });
  const changed = (...ids: string[]) =>
    listeners.get(coreHooks.resourceUpdated.id)!({
      resourceType: automationResourceTypes.automation,
      ids,
    });
  return { log, fires, runs, stored, put, start, changed };
}

describe("setup-backed triggers", () => {
  it("a fire starts a run of its own automation only", async () => {
    const h = harness();
    h.put("a", "kiel");
    h.put("b", "hamburg");
    await h.start();
    await h.fires.get("a")!({ at: "now" });
    expect([...h.runs.runs.values()].map((run) => run.automationId)).toEqual(["a"]);
  });

  it("follows automations that are added, changed, disabled and deleted", async () => {
    const h = harness();
    h.put("a", "kiel");
    await h.start();
    h.put("b", "hamburg");
    await h.changed("b");
    await h.changed("a", "b");
    h.put("a", "rostock");
    await h.changed("a");
    h.put("b", "hamburg", "disabled");
    await h.changed("b");
    h.stored.delete("a");
    await h.changed("a");
    expect(h.log).toEqual([
      "setup a/kiel",
      "setup b/hamburg",
      "removed a/kiel",
      "setup a/rostock",
      "removed b/hamburg",
      "removed a/rostock",
    ]);
  });

  it("a trigger that cannot be set up does not stop the others", async () => {
    const h = harness();
    h.put("a", "closed");
    h.put("b", "hamburg");
    await h.start();
    expect(h.log).toEqual(["setup b/hamburg"]);
  });

  it("says that a shutdown is one, so shared schedules survive it", async () => {
    const h = harness();
    h.put("a", "kiel");
    const subscriptions = await h.start();
    await subscriptions.dispose();
    expect(h.log).toEqual(["setup a/kiel", "shutdown a/kiel"]);
  });

  it("a late fire after the automation was disabled does nothing", async () => {
    const h = harness();
    h.put("a", "kiel");
    await h.start();
    const fire = h.fires.get("a")!;
    h.put("a", "kiel", "disabled");
    await fire({ at: "now" });
    expect(h.runs.runs.size).toBe(0);
  });
});
