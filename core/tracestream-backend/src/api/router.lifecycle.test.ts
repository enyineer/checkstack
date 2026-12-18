import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { DEFAULT_TRACE_STREAM_CONFIG } from "@checkstack/tracestream-common";
import { createTracestreamRouter } from "./router";
import type { TracestreamService } from "./service";

/**
 * Lifecycle announcements of the stream write handlers: the handler hands the
 * request's `context.emitHook` to the service, which records the
 * `core.resource.*` event THROUGH the write's own transaction (asserted in
 * `../lifecycle-tx.test.ts`). The router itself never emits, so no event can be
 * recorded outside the write's transaction.
 */

const MANAGE_RULE = "tracestream.stream.manage";
const STREAM = {
  id: "stream-1",
  name: "Payments",
  description: null,
  environmentId: null,
  config: DEFAULT_TRACE_STREAM_CONFIG,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

function buildRouter(overrides: Record<string, unknown>) {
  return createTracestreamRouter({
    service: overrides as unknown as TracestreamService,
    authorizeSystemLinks: async () => {},
  });
}

function adminContext() {
  const context = createMockRpcContext({
    user: { type: "user", id: "admin", accessRules: [MANAGE_RULE] },
  });
  const emitted: unknown[] = [];
  const emitHook = (async (args: unknown) => {
    emitted.push(args);
  }) as typeof context.emitHook;
  context.emitHook = emitHook;
  return { context, emitHook, emitted };
}

type Options = { emitHook: unknown };

describe("tracestream stream write handlers hand context.emitHook to the service", () => {
  it("createStream passes the request's emitHook and does not emit itself", async () => {
    const { context, emitHook, emitted } = adminContext();
    const seen: Options[] = [];
    const router = buildRouter({
      createStream: async (_input: unknown, options: Options) => {
        seen.push(options);
        return STREAM;
      },
    });

    await call(router.createStream, { name: "Payments" }, { context });

    expect(seen).toEqual([{ emitHook }]);
    expect(seen[0]?.emitHook).toBe(emitHook);
    expect(emitted).toEqual([]);
  });

  it("createStream surfaces a failing write", async () => {
    const { context } = adminContext();
    const router = buildRouter({
      createStream: async () => {
        throw new Error("boom");
      },
    });

    await expect(
      call(router.createStream, { name: "Payments" }, { context }),
    ).rejects.toThrow();
  });

  it("updateStream passes the request's emitHook", async () => {
    const { context, emitHook, emitted } = adminContext();
    const seen: Array<{ input: unknown; options: Options }> = [];
    const router = buildRouter({
      updateStream: async (input: unknown, options: Options) => {
        seen.push({ input, options });
        return STREAM;
      },
    });

    await call(
      router.updateStream,
      { id: "stream-1", body: { name: "Renamed" } },
      { context },
    );

    expect(seen).toEqual([
      { input: { id: "stream-1", body: { name: "Renamed" } }, options: { emitHook } },
    ]);
    expect(emitted).toEqual([]);
  });

  it("deleteStream passes the request's emitHook", async () => {
    const { context, emitHook, emitted } = adminContext();
    const seen: Options[] = [];
    const router = buildRouter({
      deleteStream: async (_input: unknown, options: Options) => {
        seen.push(options);
        return { deleted: true };
      },
    });

    await call(router.deleteStream, { id: "stream-1" }, { context });

    expect(seen).toEqual([{ emitHook }]);
    expect(emitted).toEqual([]);
  });

  it("setSystemLinks passes the request's emitHook to the service", async () => {
    const { context, emitHook, emitted } = adminContext();
    const seen: Options[] = [];
    const router = buildRouter({
      getSystemLinksForWrite: async () => ["sys-1"],
      setSystemLinks: async (_input: unknown, options: Options) => {
        seen.push(options);
      },
    });

    await call(
      router.setSystemLinks,
      { streamId: "stream-1", systemIds: ["sys-2", "sys-1"] },
      { context },
    );

    expect(seen).toEqual([{ emitHook }]);
    expect(emitted).toEqual([]);
  });
});
