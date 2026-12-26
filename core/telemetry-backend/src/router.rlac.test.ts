import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { type RpcContext } from "@checkstack/backend-api";
import { filterIdsByReadScope, testPluginMetadata } from "@checkstack/common";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import type { TelemetrySource } from "@checkstack/telemetry-common";
import { createTelemetryRouter } from "./router";
import type { TelemetryService } from "./service";

/**
 * RLAC partitioning tests: exercise the FULL auth middleware (via `call`) backed
 * by a stub service, proving the contract's `instanceAccess` modes gate/filter
 * as `.claude/rules/rlac.md` requires, independent of any DB.
 */

const SOURCE_TYPE = "telemetry.source";
const MANAGE_RULE = "telemetry.source.manage";

const D = new Date("2026-01-01T00:00:00Z");
const source = (id: string): TelemetrySource => ({
  id,
  sourceTypeId: "p.type",
  name: `source ${id}`,
  description: null,
  config: {},
  storedSecretFields: [],
  bindings: [{ signal: "logs", streamId: "stream-1" }],
  bindingStreamNames: { logs: "stream one" },
  enabled: true,
  intervalSeconds: null,
  satelliteId: null,
  lastRunAt: null,
  lastError: null,
  consecutiveFailures: 0,
  createdAt: D,
  updatedAt: D,
});

function stubService(overrides: Partial<TelemetryService> = {}): TelemetryService {
  const notImplemented = (name: string) => () => {
    throw new Error(`stub: ${name} not implemented`);
  };
  return {
    listSourceTypes: async () => ({ sourceTypes: [] }),
    createSource: async ({ input }) => ({
      ...source("created-id"),
      name: input.name,
    }),
    updateSource: notImplemented("updateSource") as TelemetryService["updateSource"],
    deleteSource: async () => {},
    getSource: async ({ id }) => source(id),
    listSources: async ({ scope } = {}) => ({
      sources: filterIdsByReadScope({
        scope: scope ?? { kind: "all", except: [] },
        ids: ["src-1", "src-2"],
      }).map((id) => source(id)),
    }),
    listBindableStreams: async () => ({ streams: [] }),
    rotateWebhookSecret: async ({ id }) => ({
      path: `/api/telemetry/hooks/${id}`,
      secret: "ckwh_secret",
    }),
    rotatePushToken: async () => ({
      token: "ckpush_secret",
      endpoints: [{ kind: "otlp", path: "/api/x/v1/logs", label: "OTLP logs" }],
    }),
    resolveRunnableConfig: async () => ({}),
    runConfigTest: async () => ({ supported: true, ok: true, message: "Connection ok." }),
    listSatelliteSources: async () => ({ sources: [] }),
    handleStreamDeleted: async () => {},
    ...overrides,
  };
}

const buildRouter = (overrides?: Partial<TelemetryService>) =>
  createTelemetryRouter({ service: stubService(overrides) });

const teamUser = { type: "user" as const, id: "team-user", accessRules: [] as string[] };

/** Auth stub where the caller may access exactly `grantedIds`. */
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
      hasAnyTypeGrant: mock(async () => ({ hasGrant: granted.size > 0 })),
      resolveReadScope: mock(async () => ({
        kind: "ids" as const,
        ids: [...granted],
      })),
    } as unknown as RpcContext["auth"],
  };
}

describe("listSourceTypes (typeScoped)", () => {
  it("a team-scoped caller with ANY grant may list the catalog", async () => {
    const context = createMockRpcContext({ user: teamUser, ...grantAuth(["src-1"]) });
    const result = await call(buildRouter().listSourceTypes, {}, { context });
    expect(result.sourceTypes).toEqual([]);
  });

  it("a caller with no grant and no global rule is FORBIDDEN", async () => {
    const context = createMockRpcContext({ user: teamUser, ...grantAuth([]) });
    await expect(
      call(buildRouter().listSourceTypes, {}, { context }),
    ).rejects.toThrow(/FORBIDDEN|Missing access/i);
  });
});

describe("getSource (idParam)", () => {
  it("allows a granted id, denies an ungranted id", async () => {
    const ctx = () => createMockRpcContext({ user: teamUser, ...grantAuth(["src-1"]) });
    expect((await call(buildRouter().getSource, { id: "src-1" }, { context: ctx() })).id).toBe(
      "src-1",
    );
    await expect(
      call(buildRouter().getSource, { id: "src-2" }, { context: ctx() }),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });
});

describe("listSources (listFilter) partitioning", () => {
  it("a team-scoped caller sees ONLY sources their team is granted", async () => {
    const context = createMockRpcContext({ user: teamUser, ...grantAuth(["src-1"]) });
    const result = await call(buildRouter().listSources, {}, { context });
    expect(result.sources.map((s) => s.id)).toEqual(["src-1"]);
  });
});

describe("update / delete gated on manage (idParam)", () => {
  it("denies an ungranted id", async () => {
    const context = () => createMockRpcContext({ user: teamUser, ...grantAuth([]) });
    await expect(
      call(buildRouter().deleteSource, { id: "src-1" }, { context: context() }),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });
});

describe("rotating an ingest credential is an admin, global rule", () => {
  const CREDENTIAL_RULE = "telemetry.source-credential.manage";
  const credentialHolder = {
    type: "user" as const,
    id: "credential-holder",
    accessRules: [CREDENTIAL_RULE],
  };

  it("denies a team that owns the source (a manage grant on the instance is not enough)", async () => {
    const context = () =>
      createMockRpcContext({ user: teamUser, ...grantAuth(["src-1"]) });
    await expect(
      call(buildRouter().rotateWebhookSecret, { id: "src-1" }, { context: context() }),
    ).rejects.toThrow(/FORBIDDEN|Missing access/i);
    await expect(
      call(buildRouter().rotatePushToken, { id: "src-1" }, { context: context() }),
    ).rejects.toThrow(/FORBIDDEN|Missing access/i);
  });

  it("denies a global source manager who lacks the credential rule", async () => {
    const manager = {
      type: "user" as const,
      id: "manager",
      accessRules: [MANAGE_RULE],
    };
    const context = createMockRpcContext({
      user: manager,
      pluginMetadata: testPluginMetadata({ pluginId: "telemetry" }),
      ...grantAuth([]),
    });
    await expect(
      call(buildRouter().rotatePushToken, { id: "src-1" }, { context }),
    ).rejects.toThrow(/FORBIDDEN|Missing access/i);
  });

  it("allows the credential rule holder", async () => {
    const context = createMockRpcContext({
      user: credentialHolder,
      pluginMetadata: testPluginMetadata({ pluginId: "telemetry" }),
      ...grantAuth([]),
    });
    const webhook = await call(
      buildRouter().rotateWebhookSecret,
      { id: "src-1" },
      { context },
    );
    expect(webhook.secret).toBe("ckwh_secret");
    const push = await call(
      buildRouter().rotatePushToken,
      { id: "src-1" },
      { context },
    );
    expect(push.token).toBe("ckpush_secret");
  });
});

describe("testSourceConfig (fresh editor, typeScoped)", () => {
  it("a source manager (any grant) may run a fresh-editor test", async () => {
    const context = createMockRpcContext({ user: teamUser, ...grantAuth(["src-1"]) });
    const result = await call(
      buildRouter().testSourceConfig,
      { sourceTypeId: "p.type", config: {} },
      { context },
    );
    expect(result.ok).toBe(true);
    expect(result.message).toBe("Connection ok.");
    expect(typeof result.durationMs).toBe("number");
  });

  it("answers a failing and a throwing dry run with a failed result", async () => {
    const context = createMockRpcContext({ user: teamUser, ...grantAuth(["src-1"]) });
    const failing = await call(
      buildRouter({
        runConfigTest: async () => ({ supported: true, ok: false, message: "401 from vendor" }),
      }).testSourceConfig,
      { sourceTypeId: "p.type", config: {} },
      { context },
    );
    expect(failing).toMatchObject({ supported: true, ok: false, message: "401 from vendor" });
    const throwing = await call(
      buildRouter({
        runConfigTest: async () => {
          throw new Error("secret store down");
        },
      }).testExistingSource,
      { sourceTypeId: "p.type", config: {}, sourceId: "src-1" },
      { context },
    );
    expect(throwing).toMatchObject({ supported: true, ok: false, message: "secret store down" });
  });

  it("a caller with no grant is FORBIDDEN", async () => {
    const context = createMockRpcContext({ user: teamUser, ...grantAuth([]) });
    await expect(
      call(
        buildRouter().testSourceConfig,
        { sourceTypeId: "p.type", config: {} },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Missing access/i);
  });
});

describe("testExistingSource (secret reuse, idParam on sourceId)", () => {
  it("allows reusing a granted source's stored secrets", async () => {
    const context = createMockRpcContext({ user: teamUser, ...grantAuth(["src-1"]) });
    const result = await call(
      buildRouter().testExistingSource,
      { sourceTypeId: "p.type", config: {}, sourceId: "src-1" },
      { context },
    );
    expect(result.ok).toBe(true);
  });

  it("denies reusing an ungranted source's stored secrets (middleware idParam)", async () => {
    const context = createMockRpcContext({ user: teamUser, ...grantAuth(["src-1"]) });
    await expect(
      call(
        buildRouter().testExistingSource,
        { sourceTypeId: "p.type", config: {}, sourceId: "src-2" },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|Access denied/i);
  });
});

describe("createSource (create mode)", () => {
  it("a creator grant writes the owning-team grant for the new id", async () => {
    let ownerWrite: { objectType: string; objectId: string; teamId: string } | undefined;
    const setOwner = mock(
      async (arg: { objectType: string; objectId: string; teamId: string }) => {
        ownerWrite = arg;
      },
    );
    const context = createMockRpcContext({
      user: teamUser,
      pluginMetadata: testPluginMetadata({ pluginId: "telemetry" }),
      auth: {
        authorizeCreate: mock(async () => ({ ownerTeamId: "team-42", isPrivate: false })),
        setOwner,
      } as unknown as RpcContext["auth"],
    });
    const result = await call(
      buildRouter().createSource,
      {
        sourceTypeId: "p.type",
        name: "New source",
        config: {},
        bindings: [{ signal: "logs", streamId: "stream-1" }],
        enabled: true,
        teamId: "team-42",
      },
      { context },
    );
    expect(result.id).toBe("created-id");
    expect(setOwner).toHaveBeenCalledTimes(1);
    expect(ownerWrite).toMatchObject({
      objectType: SOURCE_TYPE,
      objectId: "created-id",
      teamId: "team-42",
    });
  });

  it("a global manage-rule holder creates without an owning-team write", async () => {
    const setOwner = mock(async () => {});
    const context = createMockRpcContext({
      user: { type: "user", id: "admin", accessRules: [MANAGE_RULE] },
      pluginMetadata: testPluginMetadata({ pluginId: "telemetry" }),
      auth: {
        authorizeCreate: mock(async () => ({ ownerTeamId: null, isPrivate: false })),
        setOwner,
      } as unknown as RpcContext["auth"],
    });
    const result = await call(
      buildRouter().createSource,
      {
        sourceTypeId: "p.type",
        name: "New source",
        config: {},
        bindings: [{ signal: "logs", streamId: "stream-1" }],
        enabled: true,
      },
      { context },
    );
    expect(result.name).toBe("New source");
    expect(setOwner).not.toHaveBeenCalled();
  });
});
