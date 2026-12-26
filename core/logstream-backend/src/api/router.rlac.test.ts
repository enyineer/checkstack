import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import type { RpcContext } from "@checkstack/backend-api";
import { filterIdsByReadScope, type ReadScope, testPluginMetadata } from "@checkstack/common";
import {
  DEFAULT_LOG_STREAM_CONFIG,
  bandFromSeverityNumber,
  FindEventsByTraceIdSchema,
  type LogStream,
  type LogPattern,
  type LogEvent,
} from "@checkstack/logstream-common";
import { createLogstreamRouter } from "./router";
import type { LogstreamService } from "./service";
import type { SystemLinkAuthorizer } from "./system-links-auth";


/** Applies a read scope to canned rows, as the service's query would. */
function inScope<T extends { id: string }>({
  scope,
  items,
}: {
  scope?: ReadScope;
  items: T[];
}): T[] {
  if (!scope) return items;
  const readable = new Set(
    filterIdsByReadScope({ scope, ids: items.map((item) => item.id) }),
  );
  return items.filter((item) => readable.has(item.id));
}

/**
 * RLAC partitioning tests. These exercise the FULL auth middleware (via `call`,
 * which runs the same instanceAccess chain the real transport does), backed by a
 * stub service - so they prove the CONTRACT's `instanceAccess` modes actually
 * gate/filter as `.claude/rules/rlac.md` requires, independent of any DB.
 */

const STREAM_TYPE = "logstream.stream";
const READ_RULE = "logstream.stream.read";
const MANAGE_RULE = "logstream.stream.manage";

const stream = (id: string, name: string): LogStream => ({
  id,
  name,
  description: null,
  environmentId: null,
  config: DEFAULT_LOG_STREAM_CONFIG,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
});

const STREAM_1 = stream("stream-1", "Payments logs");
const STREAM_2 = stream("stream-2", "Checkout logs");

const userPattern = (id: string, streamId: string): LogPattern => ({
  id,
  streamId,
  template: "user <*>",
  tokenCount: 2,
  firstSeenAt: new Date("2026-01-01T00:00:00Z"),
  lastSeenAt: new Date("2026-01-01T00:00:00Z"),
  sampleBody: "user <*>",
  totalCount: 0,
  severityMax: 0,
  band: bandFromSeverityNumber(0),
  origin: "user",
  hidden: false,
  mute: null,
});

const event = (id: string, streamId: string): LogEvent => ({
  id,
  streamId,
  ts: new Date("2026-01-01T00:00:00Z"),
  observedAt: new Date("2026-01-01T00:00:00Z"),
  severityNumber: 9,
  severityText: null,
  band: "info",
  body: "correlated line",
  attributes: null,
  resource: null,
  patternId: null,
  traceId: "trace-x",
  spanId: null,
});

/** A LogstreamService stub: canned reads, overridable per test. */
function stubService(overrides: Partial<LogstreamService> = {}): LogstreamService {
  const notImplemented = (name: string) => () => {
    throw new Error(`stub: ${name} not implemented`);
  };
  return {
    createStream: async (input) => ({ ...stream("created-id", input.name) }),
    updateStream: notImplemented("updateStream"),
    deleteStream: async () => ({ deleted: true }),
    listStreams: async ({ scope } = {}) => ({
      streams: inScope({ scope, items: [STREAM_1, STREAM_2] }),
    }),
    listStreamSummaries: async ({ scope } = {}) => ({
      summaries: inScope({ scope, items: [
        {
          id: STREAM_1.id,
          lastReceivedAt: null,
          last24hErrorCount: 3,
          last24hWarnCount: 1,
          patternCount: 5,
        },
        {
          id: STREAM_2.id,
          lastReceivedAt: null,
          last24hErrorCount: 0,
          last24hWarnCount: 0,
          patternCount: 0,
        },
      ] }),
    }),
    getStream: async ({ id }) => stream(id, "Some stream"),
    listStreamsForPicker: async ({ scope }) => inScope({ scope, items: [
      { id: STREAM_1.id, name: STREAM_1.name },
      { id: STREAM_2.id, name: STREAM_2.name },
    ] }),
    searchEvents: async () => ({ events: [], nextCursor: null }),
    resolveStreamScope: async () => [
      { id: STREAM_1.id, name: STREAM_1.name },
      { id: STREAM_2.id, name: STREAM_2.name },
    ],
    // Echo the AUTHORIZED stream ids back as one event each, so a test sees
    // exactly which streams the handler let through to the query.
    searchEventsInStreams: async ({ streamIds }) => ({
      events: streamIds.map((id, i) => event(String(i + 1), id)),
      nextCursor: null,
    }),
    getSeverityBucketsInStreams: async () => ({ grain: "minute", points: [] }),
    // 10 lines (1 problem) per authorized stream, so a test sees exactly which
    // streams the handler let through to the count.
    countLogsInStreams: async ({ streamIds }) => ({
      total: streamIds.length * 10,
      problems: streamIds.length,
      byStream: streamIds.map((streamId) => ({ streamId, count: 10 })),
    }),
    listPatternsInStreams: async ({ streamIds }) =>
      streamIds.map((id) => userPattern(`p-${id}`, id)),
    findEventsByTraceId: async ({ scope }) => ({
      matches: inScope({ scope, items: [
        {
          id: STREAM_1.id,
          streamName: STREAM_1.name,
          events: [event("1", STREAM_1.id)],
        },
        {
          id: STREAM_2.id,
          streamName: STREAM_2.name,
          events: [event("2", STREAM_2.id)],
        },
      ] }),
    }),
    getSeverityBuckets: notImplemented("getSeverityBuckets"),
    getPatternBuckets: notImplemented("getPatternBuckets"),
    listPatterns: async () => [],
    createPattern: async ({ streamId, template }) => ({
      ...userPattern("created-pattern", streamId),
      template,
    }),
    deletePattern: async () => {},
    setPatternHidden: async ({ streamId, patternId, hidden }) => ({
      ...userPattern(patternId, streamId),
      hidden,
    }),
    setPatternMuted: async ({ patternId, muted }, { actor }) => ({
      patternId,
      mute: muted
        ? { mutedAt: new Date(), mutedBy: actor, reason: null, until: null }
        : null,
      referencingChecks: [],
    }),
    testPattern: async () => ({ matchCount: 0, samples: [] }),
    maskLine: async ({ body }) => ({ template: body }),
    listPatternVariables: async () => ({
      variables: [],
      summaryWindowSeconds: 86_400,
    }),
    listImportantEvents: async () => ({ events: [], nextCursor: null }),
    getStreamOverview: notImplemented("getStreamOverview"),
    listSystemLinks: async () => ({ systemIds: ["system-1"] }),
    // The write path reads persisted links (for the added-only computation);
    // canned to one already-linked system so tests can assert "adds only".
    getSystemLinksForUpdate: async () => ({ systemIds: ["system-1"] }),
    setSystemLinks: async () => {},
    listStreamsForSystem: async ({ scope }) => ({
      streams: inScope({ scope, items: [
        { id: STREAM_1.id, name: STREAM_1.name },
        { id: STREAM_2.id, name: STREAM_2.name },
      ] }),
    }),
    listLinkedStreamStatuses: async ({ scope }) => ({
      matches: inScope({ scope, items: [
        {
          id: STREAM_1.id,
          name: STREAM_1.name,
          systemIds: ["system-1"],
          lastImportantEvent: { type: "spike", ts: new Date("2026-01-01T00:00:00Z") },
        },
        {
          id: STREAM_2.id,
          name: STREAM_2.name,
          systemIds: ["system-1"],
          lastImportantEvent: null,
        },
      ] }),
    }),
    listServiceNames: async () => ({ serviceNames: ["checkout-api"] }),
    ...overrides,
  };
}

const buildRouter = (
  overrides?: Partial<LogstreamService>,
  authorizeSystemLinks: SystemLinkAuthorizer = async () => {},
) =>
  createLogstreamRouter({
    service: stubService(overrides),
    authorizeSystemLinks,
    findPatternAlerts: async () => [],
  });

/** A team-scoped principal holding only the grants an override resolves. */
const teamUser = { type: "user" as const, id: "team-user", accessRules: [] as string[] };

/** Auth stub where the caller may access exactly `grantedIds` at any action. */
function grantAuth(grantedIds: string[]): Partial<RpcContext> {
  const granted = new Set(grantedIds);
  return {
    auth: {
      check: mock(async ({ objectId }: { objectId: string }) => ({
        hasAccess: granted.has(objectId),
      })),
      listAccessibleObjectIds: mock(
        async ({ objectIds }: { objectIds: string[] }) =>
          objectIds.filter((id) => granted.has(id)),
      ),
      resolveReadScope: mock(async () => ({
        kind: "ids" as const,
        ids: [...granted],
      })),
      hasAnyTypeGrant: mock(async () => ({ hasGrant: granted.size > 0 })),
    } as unknown as RpcContext["auth"],
  };
}

describe("listStreams (listKey) partitioning", () => {
  it("a global read-rule holder sees every stream", async () => {
    const context = createMockRpcContext({
      user: { type: "user", id: "admin", accessRules: [READ_RULE] },
    });
    const result = await call(buildRouter().listStreams, {}, { context });
    expect(result.streams.map((s) => s.id)).toEqual(["stream-1", "stream-2"]);
  });

  it("a team-scoped caller sees ONLY streams their team is granted", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(buildRouter().listStreams, {}, { context });
    expect(result.streams.map((s) => s.id)).toEqual(["stream-1"]);
  });
});

describe("listStreamsForPicker (typeScoped, read-scoped rows)", () => {
  it("a team-scoped caller sees ONLY the streams its grants reach", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(buildRouter().listStreamsForPicker, {}, { context });
    expect(result.map((s) => s.id)).toEqual(["stream-1"]);
  });

  it("a global reader does not see a team-private stream", async () => {
    const base = createMockRpcContext({
      user: { type: "user", id: "admin", accessRules: [READ_RULE] },
    });
    const context = {
      ...base,
      auth: {
        ...base.auth,
        resolveReadScope: mock(async () => ({
          kind: "all" as const,
          except: ["stream-2"],
        })),
      },
    };
    const result = await call(buildRouter().listStreamsForPicker, {}, { context });
    expect(result.map((s) => s.id)).toEqual(["stream-1"]);
  });

  it("a creator-only caller (no read grant) may open the picker but sees nothing", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth([]),
    });
    context.auth.hasAnyTypeGrant = mock(async () => ({ hasGrant: true }));
    const result = await call(buildRouter().listStreamsForPicker, {}, { context });
    expect(result).toEqual([]);
  });
});

describe("listStreamSummaries (listKey) partitioning", () => {
  it("a global read-rule holder sees every summary", async () => {
    const context = createMockRpcContext({
      user: { type: "user", id: "admin", accessRules: [READ_RULE] },
    });
    const result = await call(
      buildRouter().listStreamSummaries,
      {},
      { context },
    );
    expect(result.summaries.map((s) => s.id)).toEqual(["stream-1", "stream-2"]);
  });

  it("a team-scoped caller sees ONLY summaries their team is granted", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(
      buildRouter().listStreamSummaries,
      {},
      { context },
    );
    expect(result.summaries.map((s) => s.id)).toEqual(["stream-1"]);
    expect(result.summaries[0]!.last24hErrorCount).toBe(3);
  });
});

describe("getStream (idParam) authorization", () => {
  it("allows a granted id", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(
      buildRouter().getStream,
      { id: "stream-1" },
      { context },
    );
    expect(result.id).toBe("stream-1");
  });

  it("denies an ungranted id with FORBIDDEN", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    await expect(
      call(buildRouter().getStream, { id: "stream-2" }, { context }),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });
});

describe("searchEvents (idParam read) authorization", () => {
  it("denies an ungranted streamId with FORBIDDEN", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    await expect(
      call(
        buildRouter().searchEvents,
        { streamId: "stream-2", limit: 100 },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });

  it("allows a granted streamId", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(
      buildRouter().searchEvents,
      { streamId: "stream-1", limit: 100 },
      { context },
    );
    expect(result.events).toEqual([]);
  });
});

describe("findEventsByTraceId (listKey 'matches') post-filter", () => {
  // from/to are REQUIRED by the contract; the stub ignores them but they must
  // be present for the input to validate.
  const WINDOW = {
    from: new Date("2026-01-01T00:00:00Z"),
    to: new Date("2026-01-01T01:00:00Z"),
  };

  it("a team-scoped caller sees only matches on granted streams (keyed on item id)", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-2"]),
    });
    const result = await call(
      buildRouter().findEventsByTraceId,
      { traceId: "trace-x", ...WINDOW, limitPerStream: 50 },
      { context },
    );
    expect(result.matches.map((m) => m.id)).toEqual(["stream-2"]);
  });

  it("a global read-rule holder sees every stream the trace appears in", async () => {
    const context = createMockRpcContext({
      user: { type: "user", id: "admin", accessRules: [READ_RULE] },
    });
    const result = await call(
      buildRouter().findEventsByTraceId,
      { traceId: "trace-x", ...WINDOW, limitPerStream: 50 },
      { context },
    );
    expect(result.matches.map((m) => m.id)).toEqual(["stream-1", "stream-2"]);
  });

  it("the contract REQUIRES the time window (from/to) - a missing window is rejected", () => {
    // The required window is what keeps every scan ts-bounded (DoS guard); the
    // schema must reject an input without it.
    expect(
      FindEventsByTraceIdSchema.safeParse({ traceId: "trace-x" }).success,
    ).toBe(false);
    expect(
      FindEventsByTraceIdSchema.safeParse({
        traceId: "trace-x",
        from: new Date(),
        to: new Date(),
      }).success,
    ).toBe(true);
  });
});

describe("createStream (create mode)", () => {
  it("a creator grant writes the owning-team grant for the new id", async () => {
    let ownerWrite: { objectType: string; objectId: string; teamId: string } | undefined;
    const setOwner = mock(
      async (arg: { objectType: string; objectId: string; teamId: string }) => {
        ownerWrite = arg;
      },
    );
    const context = createMockRpcContext({
      user: teamUser,
      pluginMetadata: testPluginMetadata({ pluginId: "logstream" }),
      auth: {
        authorizeCreate: mock(async () => ({
          ownerTeamId: "team-42",
          isPrivate: false,
        })),
        setOwner,
      } as unknown as RpcContext["auth"],
    });
    const result = await call(
      buildRouter().createStream,
      { name: "New stream", teamId: "team-42" },
      { context },
    );
    expect(result.id).toBe("created-id");
    expect(setOwner).toHaveBeenCalledTimes(1);
    expect(ownerWrite).toMatchObject({
      objectType: STREAM_TYPE,
      objectId: "created-id",
      teamId: "team-42",
    });
  });

  it("a global manage-rule holder creates without an owning-team write", async () => {
    const setOwner = mock(async () => {});
    const context = createMockRpcContext({
      user: { type: "user", id: "admin", accessRules: [MANAGE_RULE] },
      auth: {
        authorizeCreate: mock(async () => ({
          ownerTeamId: null,
          isPrivate: false,
        })),
        setOwner,
      } as unknown as RpcContext["auth"],
    });
    const result = await call(
      buildRouter().createStream,
      { name: "New stream" },
      { context },
    );
    expect(result.name).toBe("New stream");
    expect(setOwner).not.toHaveBeenCalled();
  });
});

describe("createPattern/deletePattern gated on manage (idParam streamId)", () => {
  it("a manage grant on the stream may create a pattern", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(
      buildRouter().createPattern,
      { streamId: "stream-1", template: "user <*>" },
      { context },
    );
    expect(result.id).toBe("created-pattern");
    expect(result.origin).toBe("user");
  });

  it("no grant on the stream is FORBIDDEN for createPattern", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth([]),
    });
    await expect(
      call(
        buildRouter().createPattern,
        { streamId: "stream-1", template: "user <*>" },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });

  it("a grant on another stream cannot create on this stream (cross-stream denial)", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-2"]),
    });
    await expect(
      call(
        buildRouter().createPattern,
        { streamId: "stream-1", template: "user <*>" },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });

  it("a manage grant on the stream may delete a pattern", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    await expect(
      call(
        buildRouter().deletePattern,
        { streamId: "stream-1", patternId: "p-1" },
        { context },
      ),
    ).resolves.toBeUndefined();
  });

  it("no grant on the stream is FORBIDDEN for deletePattern", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth([]),
    });
    await expect(
      call(
        buildRouter().deletePattern,
        { streamId: "stream-1", patternId: "p-1" },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });

  it("a manage grant on the stream may hide a pattern", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(
      buildRouter().setPatternHidden,
      { streamId: "stream-1", patternId: "p-1", hidden: true },
      { context },
    );
    expect(result.hidden).toBe(true);
  });

  it("a manage grant on the stream may mute a pattern, recorded as the caller", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(
      buildRouter().setPatternMuted,
      { streamId: "stream-1", patternId: "p-1", muted: true },
      { context },
    );
    expect(result.mute?.mutedBy).toMatchObject({ type: "user", id: teamUser.id });
  });

  it("no grant on the stream is FORBIDDEN for setPatternMuted (same gate as hide)", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-2"]),
    });
    await expect(
      call(
        buildRouter().setPatternMuted,
        { streamId: "stream-1", patternId: "p-1", muted: true },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });

  it("no grant on the stream is FORBIDDEN for setPatternHidden", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth([]),
    });
    await expect(
      call(
        buildRouter().setPatternHidden,
        { streamId: "stream-1", patternId: "p-1", hidden: true },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });
});

describe("system links: read/write gating + listKey post-filter", () => {
  it("listSystemLinks: a read grant on the stream may read its links", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(
      buildRouter().listSystemLinks,
      { streamId: "stream-1" },
      { context },
    );
    expect(result.systemIds).toEqual(["system-1"]);
  });

  it("listSystemLinks: a grant on another stream is FORBIDDEN (cross-stream)", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-2"]),
    });
    await expect(
      call(buildRouter().listSystemLinks, { streamId: "stream-1" }, { context }),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });

  it("setSystemLinks: a manage grant on the stream may replace links", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    await expect(
      call(
        buildRouter().setSystemLinks,
        { streamId: "stream-1", systemIds: ["system-1"] },
        { context },
      ),
    ).resolves.toBeUndefined();
  });

  it("setSystemLinks: an ungranted stream is FORBIDDEN BEFORE the authorizer runs", async () => {
    const authorize = mock<SystemLinkAuthorizer>(async () => {});
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth([]),
    });
    await expect(
      call(
        buildRouter(undefined, authorize).setSystemLinks,
        { streamId: "stream-1", systemIds: ["system-9"] },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
    // The stream manage gate rejects first, so the catalog authorizer never runs.
    expect(authorize).not.toHaveBeenCalled();
  });

  it("setSystemLinks: the authorizer runs for ONLY the newly-added systems", async () => {
    const authorize = mock<SystemLinkAuthorizer>(async () => {});
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1", "system-2"]),
    });
    // Persisted = ["system-1"] (stub). Requested adds system-2 and keeps
    // system-1, so only system-2 is authorized (added-only).
    await call(
      buildRouter(undefined, authorize).setSystemLinks,
      { streamId: "stream-1", systemIds: ["system-1", "system-2"] },
      { context },
    );
    expect(authorize).toHaveBeenCalledTimes(1);
    expect(authorize.mock.calls[0]![0]!.systemIds).toEqual(["system-2"]);
  });

  it("setSystemLinks: the authorizer is SKIPPED when nothing is added (unlink / no-op)", async () => {
    const authorize = mock<SystemLinkAuthorizer>(async () => {});
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    // Persisted = ["system-1"]; requesting the empty set only REMOVES - no adds,
    // so no readability check is needed.
    await call(
      buildRouter(undefined, authorize).setSystemLinks,
      { streamId: "stream-1", systemIds: [] },
      { context },
    );
    expect(authorize).not.toHaveBeenCalled();
  });

  it("setSystemLinks: an authorizer rejection (unreadable added system) propagates", async () => {
    const authorize = mock<SystemLinkAuthorizer>(async () => {
      throw new Error("You can only link systems you can access.");
    });
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    await expect(
      call(
        buildRouter(undefined, authorize).setSystemLinks,
        { streamId: "stream-1", systemIds: ["system-1", "system-forbidden"] },
        { context },
      ),
    ).rejects.toThrow(/only link systems you can access/i);
  });

  it("listStreamsForSystem (listKey 'streams'): team caller sees only granted streams", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-2"]),
    });
    const result = await call(
      buildRouter().listStreamsForSystem,
      { systemId: "system-1" },
      { context },
    );
    expect(result.streams.map((s) => s.id)).toEqual(["stream-2"]);
  });

  it("listStreamsForSystem: a global read-rule holder sees every linked stream", async () => {
    const context = createMockRpcContext({
      user: { type: "user", id: "admin", accessRules: [READ_RULE] },
    });
    const result = await call(
      buildRouter().listStreamsForSystem,
      { systemId: "system-1" },
      { context },
    );
    expect(result.streams.map((s) => s.id)).toEqual(["stream-1", "stream-2"]);
  });

  it("listLinkedStreamStatuses (listKey 'matches'): team caller sees only granted streams", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(
      buildRouter().listLinkedStreamStatuses,
      { systemIds: ["system-1"] },
      { context },
    );
    expect(result.matches.map((m) => m.id)).toEqual(["stream-1"]);
    expect(result.matches[0]!.lastImportantEvent?.type).toBe("spike");
  });

  it("listLinkedStreamStatuses: a global read-rule holder sees every match", async () => {
    const context = createMockRpcContext({
      user: { type: "user", id: "admin", accessRules: [READ_RULE] },
    });
    const result = await call(
      buildRouter().listLinkedStreamStatuses,
      { systemIds: ["system-1"] },
      { context },
    );
    expect(result.matches.map((m) => m.id)).toEqual(["stream-1", "stream-2"]);
  });

  it("listServiceNames: a read grant on the stream may read its service names", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(
      buildRouter().listServiceNames,
      { streamId: "stream-1" },
      { context },
    );
    expect(result.serviceNames).toEqual(["checkout-api"]);
  });

  it("listServiceNames: a grant on another stream is FORBIDDEN (cross-stream)", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-2"]),
    });
    await expect(
      call(buildRouter().listServiceNames, { streamId: "stream-1" }, { context }),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });
});

describe("testPattern/listPatternVariables gated on read (idParam streamId)", () => {
  it("a read grant on the stream may dry-run a pattern", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(
      buildRouter().testPattern,
      { streamId: "stream-1", template: "user <*>", sampleLimit: 100 },
      { context },
    );
    expect(result.matchCount).toBe(0);
  });

  it("a grant on another stream cannot dry-run on this stream (cross-stream denial)", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-2"]),
    });
    await expect(
      call(
        buildRouter().testPattern,
        { streamId: "stream-1", template: "user <*>", sampleLimit: 100 },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });

  it("a read grant on the stream may list pattern variables", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(
      buildRouter().listPatternVariables,
      { streamId: "stream-1", patternId: "p-1" },
      { context },
    );
    expect(result.variables).toEqual([]);
  });

  it("no grant on the stream is FORBIDDEN for listPatternVariables", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth([]),
    });
    await expect(
      call(
        buildRouter().listPatternVariables,
        { streamId: "stream-1", patternId: "p-1" },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });

  it("a read grant on the stream may mask a line", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(
      buildRouter().maskLine,
      { streamId: "stream-1", body: "user logged in 42" },
      { context },
    );
    expect(result.template).toBe("user logged in 42");
  });

  it("a grant on another stream cannot mask on this stream (cross-stream denial)", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-2"]),
    });
    await expect(
      call(
        buildRouter().maskLine,
        { streamId: "stream-1", body: "user logged in 42" },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });
});

describe("searchEventsAcrossStreams (handler-enforced scope)", () => {
  const WINDOW = {
    from: new Date("2026-01-01T00:00:00Z"),
    to: new Date("2026-01-01T01:00:00Z"),
  };

  it("a global read-rule holder queries every stream in scope", async () => {
    const context = createMockRpcContext({
      user: { type: "user", id: "admin", accessRules: [READ_RULE] },
    });
    const result = await call(
      buildRouter().searchEventsAcrossStreams,
      { ...WINDOW, limit: 10 },
      { context },
    );
    expect(result.streams.map((s) => s.id)).toEqual(["stream-1", "stream-2"]);
    expect(result.events.map((e) => e.streamId)).toEqual([
      "stream-1",
      "stream-2",
    ]);
  });

  it("a team-grant holder queries only granted streams; named others are denied", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-2"]),
    });
    const result = await call(
      buildRouter().searchEventsAcrossStreams,
      { ...WINDOW, streamIds: ["stream-1", "stream-2"], limit: 10 },
      { context },
    );
    expect(result.events.map((e) => e.streamId)).toEqual(["stream-2"]);
    expect(result.streams.map((s) => s.id)).toEqual(["stream-2"]);
    expect(result.deniedStreamIds).toEqual(["stream-1"]);
  });

  it("a caller with neither a rule nor a grant is denied before any query", async () => {
    // The listFilter middleware already refuses a caller with no grant of the
    // type at all; the pure decision (multi-stream.test.ts) is the second
    // line and would return an empty scope.
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth([]),
    });
    await expect(
      call(
        buildRouter().searchEventsAcrossStreams,
        { ...WINDOW, limit: 10 },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Access denied|Not authorized/i);
  });

  it("a service caller queries every stream in scope", async () => {
    const context = createMockRpcContext({
      user: { type: "service" as const, pluginId: "ai" },
    });
    const result = await call(
      buildRouter().searchEventsAcrossStreams,
      { ...WINDOW, limit: 10 },
      { context },
    );
    expect(result.events.map((e) => e.streamId)).toEqual([
      "stream-1",
      "stream-2",
    ]);
  });
});

describe("listPatternsAcrossStreams (handler-enforced scope)", () => {
  it("a team-grant holder only sees patterns of granted streams", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(
      buildRouter().listPatternsAcrossStreams,
      { limit: 10 },
      { context },
    );
    expect(result.patterns.map((p) => p.streamId)).toEqual(["stream-1"]);
  });
});

describe("countLogsAcrossStreams (handler-enforced scope)", () => {
  const WINDOW = {
    from: new Date("2026-01-01T00:00:00Z"),
    to: new Date("2026-01-01T01:00:00Z"),
  };

  it("a global read-rule holder counts every stream in scope", async () => {
    const context = createMockRpcContext({
      user: { type: "user", id: "admin", accessRules: [READ_RULE] },
    });
    const result = await call(
      buildRouter().countLogsAcrossStreams,
      WINDOW,
      { context },
    );
    expect(result.total).toBe(20);
    expect(result.problems).toBe(2);
    expect(result.byStream.map((b) => b.streamId)).toEqual([
      "stream-1",
      "stream-2",
    ]);
  });

  it("a team-grant holder counts only granted streams; named others are denied", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-2"]),
    });
    const result = await call(
      buildRouter().countLogsAcrossStreams,
      { ...WINDOW, streamIds: ["stream-1", "stream-2"] },
      { context },
    );
    expect(result.total).toBe(10);
    expect(result.byStream.map((b) => b.streamId)).toEqual(["stream-2"]);
    expect(result.deniedStreamIds).toEqual(["stream-1"]);
  });

  it("a caller with neither a rule nor a grant is denied before any count", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth([]),
    });
    await expect(
      call(buildRouter().countLogsAcrossStreams, WINDOW, { context }),
    ).rejects.toThrow(/FORBIDDEN|Access denied|Not authorized/i);
  });

  it("passes the environment to the scope resolution", async () => {
    const seen: (string | undefined)[] = [];
    const service = stubService({
      resolveStreamScope: async (scope) => {
        seen.push(scope.environmentId);
        return [{ id: STREAM_1.id, name: STREAM_1.name }];
      },
    });
    const context = createMockRpcContext({
      user: { type: "user", id: "admin", accessRules: [READ_RULE] },
    });
    const router = createLogstreamRouter({
      service,
      authorizeSystemLinks: async () => {},
      findPatternAlerts: async () => [],
    });
    const result = await call(
      router.countLogsAcrossStreams,
      { ...WINDOW, environmentId: "env-prod" },
      { context },
    );
    expect(seen).toEqual(["env-prod"]);
    expect(result.total).toBe(10);
  });
});

describe("listPatternAlerts (idParam on the stream)", () => {
  const input = { streamId: "stream-1", patternId: "pat-1" };
  const alerts = [{ id: "check-1", name: "Log alert" }];
  const routerWith = () =>
    createLogstreamRouter({
      service: stubService(),
      authorizeSystemLinks: async () => {},
      findPatternAlerts: async () => alerts,
    });

  it("a global read-rule holder gets the alerts", async () => {
    const context = createMockRpcContext({
      user: { type: "user", id: "admin", accessRules: [READ_RULE] },
    });
    const result = await call(routerWith().listPatternAlerts, input, {
      context,
    });
    expect(result.alerts).toEqual(alerts);
  });

  it("a read grant on the stream gets the alerts", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-1"]),
    });
    const result = await call(routerWith().listPatternAlerts, input, {
      context,
    });
    expect(result.alerts).toEqual(alerts);
  });

  it("neither a global rule nor a grant is FORBIDDEN", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth([]),
    });
    await expect(
      call(routerWith().listPatternAlerts, input, { context }),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });

  it("a grant on another stream is FORBIDDEN", async () => {
    const context = createMockRpcContext({
      user: teamUser,
      ...grantAuth(["stream-2"]),
    });
    await expect(
      call(routerWith().listPatternAlerts, input, { context }),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });
});
