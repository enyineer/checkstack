import { describe, expect, it, mock } from "bun:test";
import { call, implement } from "@orpc/server";
import { z } from "zod";
import { proc, testPluginMetadata } from "@checkstack/common";
import { createSignal, emitsSignal } from "@checkstack/signal-common";
import { autoAuthMiddleware, type RpcContext } from "./rpc";
import { createMockRpcContext } from "./internal-test-context";
import { resolveProcedureEmissions } from "./procedure-emits";

const ITEM_CHANGED = createSignal({
  pluginMetadata: testPluginMetadata({ pluginId: "widget" }),
  event: "changed",
  payloadSchema: z.object({ id: z.string() }),
  scope: { resourceKey: (payload) => payload.id },
});

const ITEM_REMOVED = createSignal({
  pluginMetadata: testPluginMetadata({ pluginId: "widget" }),
  event: "removed",
  payloadSchema: z.object({ id: z.string(), reason: z.string() }),
  scope: "plugin",
});

const Input = z.object({ id: z.string(), note: z.string().optional() });
const Output = z.object({ ok: z.boolean() });

const base = {
  userType: "authenticated" as const,
  ai: { exclude: "Test fixture." },
  docs: { summary: "Test procedure" },
  operationType: "mutation" as const,
  access: [],
};

const contract = {
  // Shorthand: the payload is the call's input merged with its output.
  rename: proc({ ...base, emits: ITEM_CHANGED }).input(Input).output(Output),
  // Built from the call, typed against the signal.
  remove: proc({
    ...base,
    emits: emitsSignal({
      signal: ITEM_REMOVED,
      input: Input,
      payload: ({ input }) => ({ id: input.id, reason: input.note ?? "none" }),
    }),
  })
    .input(Input)
    .output(Output),
  plain: proc({ ...base }).input(Input).output(Output),
};

function contextWith() {
  const broadcastSignal = mock((_args: { signal: unknown; payload: unknown }) =>
    Promise.resolve(),
  );
  const context: RpcContext = {
    ...createMockRpcContext({ user: { type: "user", id: "u", accessRules: [] } }),
    broadcastSignal,
  };
  return { context, broadcastSignal };
}

type Handler = () => { ok: boolean } | Promise<{ ok: boolean }>;

const buildRename = (handler: Handler) =>
  implement(contract.rename)
    .$context<RpcContext>()
    .use(autoAuthMiddleware)
    .handler(handler);
const buildRemove = (handler: Handler) =>
  implement(contract.remove)
    .$context<RpcContext>()
    .use(autoAuthMiddleware)
    .handler(handler);
const buildPlain = (handler: Handler) =>
  implement(contract.plain)
    .$context<RpcContext>()
    .use(autoAuthMiddleware)
    .handler(handler);

describe("meta.emits: the framework broadcasts after a successful call", () => {
  it("broadcasts the shorthand signal with the call's own fields", async () => {
    const { context, broadcastSignal } = contextWith();
    await call(buildRename(() => ({ ok: true })), { id: "w1" }, { context });
    expect(broadcastSignal.mock.calls).toEqual([
      [{ signal: ITEM_CHANGED, payload: { id: "w1" } }],
    ]);
  });

  it("broadcasts a payload built from the call", async () => {
    const { context, broadcastSignal } = contextWith();
    await call(
      buildRemove(() => ({ ok: true })),
      { id: "w2", note: "stale" },
      { context },
    );
    expect(broadcastSignal.mock.calls).toEqual([
      [{ signal: ITEM_REMOVED, payload: { id: "w2", reason: "stale" } }],
    ]);
  });

  it("broadcasts nothing when the handler fails", async () => {
    const { context, broadcastSignal } = contextWith();
    const failing = buildRename(() => {
      throw new Error("boom");
    });
    await expect(call(failing, { id: "w3" }, { context })).rejects.toThrow();
    expect(broadcastSignal).not.toHaveBeenCalled();
  });

  it("broadcasts nothing for a procedure that declares no emits", async () => {
    const { context, broadcastSignal } = contextWith();
    await call(buildPlain(() => ({ ok: true })), { id: "w4" }, { context });
    expect(broadcastSignal).not.toHaveBeenCalled();
  });

  it("never fails a committed call when the broadcast throws", async () => {
    const { context } = contextWith();
    context.broadcastSignal = mock((_args: { signal: unknown; payload: unknown }) =>
      Promise.reject(new Error("bus down")),
    );
    const result = await call(
      buildRename(() => ({ ok: true })),
      { id: "w5" },
      { context },
    );
    expect(result).toEqual({ ok: true });
  });

  it("warns instead of failing when the context has no signal service", async () => {
    const { context } = contextWith();
    delete context.broadcastSignal;
    const result = await call(
      buildRename(() => ({ ok: true })),
      { id: "w6" },
      { context },
    );
    expect(result).toEqual({ ok: true });
    expect(context.logger.warn).toHaveBeenCalled();
  });
});

describe("resolveProcedureEmissions", () => {
  it("reports a shorthand payload the signal schema rejects, and sends nothing", () => {
    const { emissions, problems } = resolveProcedureEmissions({
      emits: ITEM_CHANGED,
      input: { note: "no id" },
      output: { ok: true },
    });
    expect(emissions).toEqual([]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("widget.changed");
  });

  it("drops fields the signal payload does not name", () => {
    const { emissions } = resolveProcedureEmissions({
      emits: ITEM_CHANGED,
      input: { id: "w7", note: "secret" },
      output: { ok: true },
    });
    expect(emissions[0]?.payload).toEqual({ id: "w7" });
  });

  it("accepts several emissions on one procedure", () => {
    const { emissions } = resolveProcedureEmissions({
      emits: [ITEM_CHANGED, ITEM_CHANGED],
      input: { id: "w8" },
      output: {},
    });
    expect(emissions).toHaveLength(2);
  });

  it("reports a reference without its definition", () => {
    const { emissions, problems } = resolveProcedureEmissions({
      emits: { id: "widget.changed", pluginId: "widget" },
      input: {},
      output: {},
    });
    expect(emissions).toEqual([]);
    expect(problems[0]).toContain("without its definition");
  });
});
