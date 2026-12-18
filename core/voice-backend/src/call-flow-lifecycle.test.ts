import { describe, expect, test } from "bun:test";
import { coreHooks, type EmitHookFn } from "@checkstack/backend-api";
import { callRouter, userPrincipal } from "@checkstack/test-utils-backend";
import { voiceResourceTypes, type FlowGraph, type StoredCallFlow } from "@checkstack/voice-common";
import { createVoiceRouter } from "./router";
import type {
  FlowTransaction,
  FlowWriteResult,
  FlowWrittenHook,
} from "./flow-service";

const admin = userPrincipal({ id: "admin", rules: ["*"] });
const TYPE = voiceResourceTypes.callFlow;

const graph: FlowGraph = {
  entryNodeId: "ack",
  nodes: [{ id: "ack", type: "voice.action", action: "acknowledge", endPorts: ["done"] }],
  edges: [],
};

const stored = (id: string): StoredCallFlow => ({
  id,
  name: "Flow",
  scope: { kind: "global" },
  isDefault: true,
  graph,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

/** The transaction handle the fake flow service hands to its write hooks. */
const TX = { execute: async () => undefined } as unknown as FlowTransaction;

function build({ fail = false }: { fail?: boolean } = {}) {
  const boom = async () => {
    throw new Error("db down");
  };
  const flows = {
    createDetailed: fail
      ? boom
      : async ({ onWritten }: { onWritten?: FlowWrittenHook }): Promise<FlowWriteResult> => {
          const result = { flow: stored("f2"), demotedIds: ["f1"] };
          await onWritten?.({ tx: TX, ...result });
          return result;
        },
    updateDetailed: fail
      ? boom
      : async ({ onWritten }: { onWritten?: FlowWrittenHook }): Promise<FlowWriteResult> => {
          const result = { flow: stored("f2"), demotedIds: ["f1"] };
          await onWritten?.({ tx: TX, ...result });
          return result;
        },
    remove: fail
      ? boom
      : async ({
          onRemoved,
        }: {
          onRemoved?: (input: { tx: FlowTransaction }) => Promise<void>;
        }) => {
          await onRemoved?.({ tx: TX });
        },
  };
  const router = createVoiceRouter({
    flows: flows as never,
    prerender: { flow: async () => {}, forget: async () => {} },
  } as never);
  const emitted: Array<{ hook: string; payload: unknown; tx: unknown }> = [];
  const emitHook = (async ({
    hook,
    payload,
    tx,
  }: {
    hook: { id: string };
    payload: unknown;
    tx?: unknown;
  }) => {
    emitted.push({ hook: hook.id, payload, tx });
  }) as unknown as EmitHookFn;
  return { router, emitted, emitHook };
}

describe("call flow lifecycle emission", () => {
  test("create announces the new flow and the default it displaced", async () => {
    const { router, emitted, emitHook } = build();
    await callRouter({
      procedure: router.createCallFlow,
      input: { name: "Flow", graph },
      as: admin,
      context: { emitHook },
    });
    expect(emitted).toEqual([
      { hook: coreHooks.resourceCreated.id, payload: { resourceType: TYPE, ids: ["f2"] }, tx: TX },
      {
        hook: coreHooks.resourceUpdated.id,
        payload: { resourceType: TYPE, ids: ["f1"], changedFields: ["isDefault"] },
        tx: TX,
      },
    ]);
  });

  test("update announces the changed fields and the displaced default", async () => {
    const { router, emitted, emitHook } = build();
    await callRouter({
      procedure: router.updateCallFlow,
      input: { id: "f2", name: "Renamed", isDefault: true },
      as: admin,
      context: { emitHook },
    });
    expect(emitted.map((e) => e.payload)).toEqual([
      { resourceType: TYPE, ids: ["f2"], changedFields: ["name", "isDefault"] },
      { resourceType: TYPE, ids: ["f1"], changedFields: ["isDefault"] },
    ]);
    // Every event is recorded through the write's own transaction.
    expect(emitted.map((e) => e.tx)).toEqual([TX, TX]);
  });

  test("delete announces deleted", async () => {
    const { router, emitted, emitHook } = build();
    await callRouter({
      procedure: router.deleteCallFlow,
      input: { id: "f2" },
      as: admin,
      context: { emitHook },
    });
    expect(emitted).toEqual([
      { hook: coreHooks.resourceDeleted.id, payload: { resourceType: TYPE, ids: ["f2"] }, tx: TX },
    ]);
  });

  test("a failing write emits nothing", async () => {
    const { router, emitted, emitHook } = build({ fail: true });
    for (const run of [
      () =>
        callRouter({
          procedure: router.createCallFlow,
          input: { name: "Flow", graph },
          as: admin,
          context: { emitHook },
        }),
      () =>
        callRouter({
          procedure: router.updateCallFlow,
          input: { id: "f2", name: "x" },
          as: admin,
          context: { emitHook },
        }),
      () =>
        callRouter({
          procedure: router.deleteCallFlow,
          input: { id: "f2" },
          as: admin,
          context: { emitHook },
        }),
    ]) {
      await expect(run()).rejects.toThrow();
    }
    expect(emitted).toEqual([]);
  });
});
