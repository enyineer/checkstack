import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { DEFAULT_LOG_STREAM_CONFIG } from "@checkstack/logstream-common";
import { createLogstreamRouter } from "./router";
import type { LogstreamService } from "./service";

/**
 * Lifecycle announcements of the stream write handlers: the handler hands the
 * request's `context.emitHook` to the service, which records the
 * `core.resource.*` event THROUGH the write's own transaction (asserted in
 * `../lifecycle-tx.test.ts`). The router itself never emits, so no event can be
 * recorded outside the write's transaction.
 */

const MANAGE_RULE = "logstream.stream.manage";
const STREAM = {
  id: "stream-1",
  name: "Payments",
  description: null,
  environmentId: null,
  config: DEFAULT_LOG_STREAM_CONFIG,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

function buildRouter(overrides: Record<string, unknown>) {
  return createLogstreamRouter({
    service: overrides as unknown as LogstreamService,
    authorizeSystemLinks: async () => {},
    findPatternAlerts: async () => [],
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
const PATTERN = {
  id: "p",
  streamId: "stream-1",
  template: "a <*>",
  tokenCount: 2,
  firstSeenAt: new Date("2026-01-01T00:00:00Z"),
  lastSeenAt: new Date("2026-01-01T00:00:00Z"),
  sampleBody: "a <*>",
  totalCount: 0,
  severityMax: 0,
  band: "info",
  origin: "user",
  hidden: false,
  mute: null,
};

describe("logstream stream write handlers hand context.emitHook to the service", () => {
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

  it("pattern writes pass the request's emitHook to the service", async () => {
    const { context, emitHook, emitted } = adminContext();
    const seen: string[] = [];
    const record =
      <R,>({ name, result }: { name: string; result: R }) =>
      async (_input: unknown, options: Options) => {
        expect(options.emitHook).toBe(emitHook);
        seen.push(name);
        return result;
      };
    const router = buildRouter({
      createPattern: record({ name: "createPattern", result: PATTERN }),
      deletePattern: record({ name: "deletePattern", result: undefined }),
      setPatternHidden: record({ name: "setPatternHidden", result: PATTERN }),
      setPatternMuted: record({
        name: "setPatternMuted",
        result: { patternId: "p", mute: null, referencingChecks: [] },
      }),
    });

    await call(router.createPattern, { streamId: "stream-1", template: "a <*>" }, { context });
    await call(router.deletePattern, { streamId: "stream-1", patternId: "p" }, { context });
    await call(
      router.setPatternHidden,
      { streamId: "stream-1", patternId: "p", hidden: true },
      { context },
    );
    await call(
      router.setPatternMuted,
      { streamId: "stream-1", patternId: "p", muted: false },
      { context },
    );

    expect(seen).toEqual([
      "createPattern",
      "deletePattern",
      "setPatternHidden",
      "setPatternMuted",
    ]);
    expect(emitted).toEqual([]);
  });

  it("setSystemLinks passes the request's emitHook to the service", async () => {
    const { context, emitHook, emitted } = adminContext();
    const seen: Array<{ input: unknown; options: Options }> = [];
    const router = buildRouter({
      getSystemLinksForUpdate: async () => ({ systemIds: ["sys-1"] }),
      setSystemLinks: async (input: unknown, options: Options) => {
        seen.push({ input, options });
      },
    });

    await call(
      router.setSystemLinks,
      { streamId: "stream-1", systemIds: ["sys-2", "sys-1"] },
      { context },
    );

    expect(seen).toEqual([
      {
        input: { streamId: "stream-1", systemIds: ["sys-2", "sys-1"] },
        options: { emitHook },
      },
    ]);
    expect(emitted).toEqual([]);
  });
});
