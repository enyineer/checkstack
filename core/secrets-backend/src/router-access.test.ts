import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { type AuthUser, type RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createSecretsRouter } from "./router";
import { createSecretBackendRegistry } from "./secret-backend-registry";
import type { SecretBackend, SecretReferenceContributor } from "@checkstack/secrets-backend-api";
import { Versioned, testPluginMetadata } from "@checkstack/common";
import { z } from "zod";
import { TEST_PLUGIN_ID, testBackendId } from "./testing/fake-backend";
import type { SecretPolicyStore } from "./policy-store";

/**
 * Router-level handler tests for the secrets procedures: allow / deny for each
 * principal kind (global rule, team grant, neither, service), validation
 * errors, and the handler behavior behind the gate. The drift guard for the
 * declarative `instanceAccess` modes (rlac.md): change a mode in the contract
 * and the matching case here breaks.
 */

const READ = "secrets.secret.read";
const MANAGE = "secrets.secret.manage";

type Principal = "global" | "team" | "neither" | "service";

interface Grants {
  /** Secret names the team grants cover (viewer/editor/owner). */
  owned: string[];
  /** Whether the caller holds a creator grant (may create new secrets). */
  creator: boolean;
}

function principalUser({ kind }: { kind: Principal }): AuthUser {
  if (kind === "service") return { type: "service", pluginId: "test" };
  return {
    type: "user",
    id: `${kind}-user`,
    // The global manager also reads the referencing checks (usage visibility).
    accessRules:
      kind === "global" ? [READ, MANAGE, "healthcheck.configuration.read"] : [],
  };
}

/** A context whose `auth` answers like the real S2S auth would for `kind`. */
function contextFor({
  kind,
  grants = { owned: [], creator: false },
}: {
  kind: Principal;
  grants?: Grants;
}): RpcContext {
  const base = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "secrets" }),
    user: principalUser({ kind }),
  });
  const holdsAnyGrant = kind === "team" && (grants.owned.length > 0 || grants.creator);
  return {
    ...base,
    auth: {
      ...base.auth,
      check: mock(
        async (params: { objectId: string; hasGlobalAccess: boolean }) => ({
          hasAccess:
            params.hasGlobalAccess ||
            (kind === "team" && grants.owned.includes(params.objectId)),
        }),
      ),
      hasAnyTypeGrant: mock(async () => ({ hasGrant: holdsAnyGrant })),
      listAccessibleObjectIds: mock(
        async (params: { objectIds: string[]; hasGlobalAccess: boolean }) =>
          params.hasGlobalAccess
            ? params.objectIds
            : params.objectIds.filter((id) => grants.owned.includes(id)),
      ),
      authorizeCreate: mock(async (params: { requestedTeamId?: string }) => {
        const globalHolder = kind === "global" || kind === "service";
        if (!globalHolder && !(grants.creator && params.requestedTeamId)) {
          throw Object.assign(new Error("create denied"), { code: "FORBIDDEN" });
        }
        return { ownerTeamId: params.requestedTeamId ?? null, isPrivate: false };
      }),
    },
  } as RpcContext;
}

function memoryBackend({
  writable = true,
  initial = [] as string[],
}: {
  writable?: boolean;
  initial?: string[];
}) {
  const names = new Set(initial);
  const writes: Array<{ name: string; createdBy?: string }> = [];
  const backend: SecretBackend = {
    id: testBackendId("local"),
    label: "Local",
    config: new Versioned({ version: 1, schema: z.object({}) }),
    capabilities: { write: writable, default: writable, versions: false, rotate: false },
    get: async ({ name }) => (names.has(name) ? { value: "stored" } : undefined),
    list: async () => ({
      items: [...names].map((name) => ({
        id: name,
        name,
        description: null,
        backend: testBackendId("local"),
        hasValue: true,
        createdBy: null,
        createdAt: new Date("2026-01-01"),
        updatedAt: new Date("2026-01-01"),
      })),
    }),
    ...(writable
      ? {
          set: async (input: { name: string; createdBy?: string }) => {
            names.add(input.name);
            writes.push({ name: input.name, createdBy: input.createdBy });
          },
          delete: async ({ name }: { name: string }) => {
            names.delete(name);
          },
        }
      : {}),
  };
  return { backend, names, writes };
}

function contributorFor({
  sourceId,
  references,
  fail = false,
}: {
  sourceId: string;
  references: Array<{ secretName: string; objectId: string; objectName: string }>;
  fail?: boolean;
}): SecretReferenceContributor {
  return {
    id: sourceId,
    label: "Check",
    access: {
      pluginMetadata: { pluginId: "healthcheck" },
      rule: { qualifiedId: "healthcheck.configuration.read", resource: "healthcheck", level: "read" },
    },
    listReferences: async () => {
      if (fail) throw new Error("source down");
      return references.map((r) => ({
        ...r,
        objectType: "healthcheck.healthcheck",
      }));
    },
  };
}

function build({
  writable = true,
  initial = ["OWNED", "OTHER"],
  contributors = [] as SecretReferenceContributor[],
  withPolicyStore = true,
}: {
  writable?: boolean;
  initial?: string[];
  contributors?: SecretReferenceContributor[];
  withPolicyStore?: boolean;
} = {}) {
  const memory = memoryBackend({ writable, initial });
  const registry = createSecretBackendRegistry();
  registry.register({ backend: memory.backend, owner: { pluginId: TEST_PLUGIN_ID } });
  const rotations: Array<{ name: string; rotateEveryDays: number | null }> = [];
  const rotated: string[] = [];
  const policyStore = {
    list: async () => [],
    transaction: async (run: (tx: unknown) => Promise<unknown>) =>
      run({ execute: async () => undefined }),
    setRotateEveryDays: async (input: {
      name: string;
      rotateEveryDays: number | null;
    }) => {
      rotations.push({
        name: input.name,
        rotateEveryDays: input.rotateEveryDays,
      });
    },
    recordRotation: async ({ name }: { name: string }) => {
      rotated.push(name);
    },
  } as unknown as SecretPolicyStore;
  const changes: Array<{ name: string; change: string }> = [];
  const router = createSecretsRouter({
    backends: registry,
    getActiveBackendId: async () => testBackendId("local"),
    setActiveBackendId: async () => {},
    emitChanged: async (change) => {
      changes.push(change);
    },
    recordLifecycle: async () => {},
    policyStore: withPolicyStore ? policyStore : undefined,
    listReferenceContributors: () => contributors,
    now: () => new Date("2026-06-01T00:00:00Z"),
  });
  return { router, ...memory, rotations, rotated, changes };
}

const TEAM: Grants = { owned: ["OWNED"], creator: true };

async function code(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
}

describe("secrets router: reads (typeScoped)", () => {
  const cases: Array<{ kind: Principal; grants?: Grants; allowed: boolean }> = [
    { kind: "global", allowed: true },
    { kind: "team", grants: TEAM, allowed: true },
    { kind: "neither", allowed: false },
    { kind: "service", allowed: true },
  ];

  for (const { kind, grants, allowed } of cases) {
    it(`listSecrets / listSecretNames / getBackendConfig: ${kind} ${allowed ? "allowed" : "denied"}`, async () => {
      const { router } = build();
      const context = contextFor({ kind, grants });
      const calls = [
        () => call(router.listSecrets, undefined, { context }),
        () => call(router.listSecretNames, undefined, { context }),
        () => call(router.getBackendConfig, undefined, { context }),
      ];
      for (const run of calls) {
        const result = await code(run());
        expect(result).toBe(allowed ? undefined : "FORBIDDEN");
      }
    });
  }

  it("listSecrets returns metadata only, never a value", async () => {
    const { router } = build();
    const items = await call(router.listSecrets, undefined, {
      context: contextFor({ kind: "global" }),
    });
    expect(items.map((i) => i.name).toSorted()).toEqual(["OTHER", "OWNED"]);
    expect(JSON.stringify(items)).not.toContain("value");
  });
});

describe("secrets router: setSecret (idParam name)", () => {
  it("a global manager may create or rotate any name", async () => {
    const { router, writes, changes } = build();
    const context = contextFor({ kind: "global" });
    await call(router.setSecret, { name: "BRAND_NEW", value: "v1" }, { context });
    await call(router.setSecret, { name: "OTHER", value: "v2" }, { context });
    expect(writes.map((w) => w.name)).toEqual(["BRAND_NEW", "OTHER"]);
    expect(changes.map((c) => c.change)).toEqual(["created", "rotated"]);
  });

  it("a team that owns the secret may rotate it, and records the actor", async () => {
    const { router, writes } = build();
    await call(
      router.setSecret,
      { name: "OWNED", value: "v" },
      { context: contextFor({ kind: "team", grants: TEAM }) },
    );
    expect(writes).toEqual([{ name: "OWNED", createdBy: "team-user" }]);
  });

  it("a team may NOT rotate a secret it has no grant on", async () => {
    const { router, writes } = build();
    const result = await code(
      call(
        router.setSecret,
        { name: "OTHER", value: "v" },
        { context: contextFor({ kind: "team", grants: TEAM }) },
      ),
    );
    expect(result).toBe("FORBIDDEN");
    expect(writes).toEqual([]);
  });

  it("a team cannot create a brand-new name through setSecret (it must use createSecret)", async () => {
    const { router, writes } = build();
    const result = await code(
      call(
        router.setSecret,
        { name: "BRAND_NEW", value: "v" },
        { context: contextFor({ kind: "team", grants: TEAM }) },
      ),
    );
    expect(result).toBe("FORBIDDEN");
    expect(writes).toEqual([]);
  });

  it("a caller with neither a rule nor a grant is denied; a service is trusted", async () => {
    const { router, writes } = build();
    expect(
      await code(
        call(
          router.setSecret,
          { name: "OWNED", value: "v" },
          { context: contextFor({ kind: "neither" }) },
        ),
      ),
    ).toBe("FORBIDDEN");
    await call(
      router.setSecret,
      { name: "OWNED", value: "v" },
      { context: contextFor({ kind: "service" }) },
    );
    expect(writes).toEqual([{ name: "OWNED", createdBy: undefined }]);
  });

  it("rejects an invalid name or an empty value as BAD_REQUEST", async () => {
    const { router } = build();
    const context = contextFor({ kind: "global" });
    expect(
      await code(call(router.setSecret, { name: "1bad name", value: "v" }, { context })),
    ).toBe("BAD_REQUEST");
    expect(
      await code(call(router.setSecret, { name: "GOOD", value: "" }, { context })),
    ).toBe("BAD_REQUEST");
  });

  it("answers NOT_IMPLEMENTED on a read-through backend", async () => {
    const { router } = build({ writable: false });
    expect(
      await code(
        call(
          router.setSecret,
          { name: "OWNED", value: "v" },
          { context: contextFor({ kind: "global" }) },
        ),
      ),
    ).toBe("NOT_IMPLEMENTED");
  });
});

describe("secrets router: createSecret (create mode)", () => {
  it("lets a global manager create without a team and stores the policy", async () => {
    const { router, writes, rotations } = build();
    const created = await call(
      router.createSecret,
      { name: "FRESH", value: "v", rotateEveryDays: 30 },
      { context: contextFor({ kind: "global" }) },
    );
    expect(created.name).toBe("FRESH");
    expect(writes.map((w) => w.name)).toEqual(["FRESH"]);
    expect(rotations).toEqual([{ name: "FRESH", rotateEveryDays: 30 }]);
  });

  it("lets a creator-grant team member create for their team", async () => {
    const { router, writes } = build();
    const context = contextFor({ kind: "team", grants: TEAM });
    await call(
      router.createSecret,
      { name: "TEAM_OWNED", value: "v", teamId: "team-1" },
      { context },
    );
    expect(writes.map((w) => w.name)).toEqual(["TEAM_OWNED"]);
    expect(context.auth.authorizeCreate).toHaveBeenCalled();
  });

  it("denies a caller with no rule and no creator grant", async () => {
    const { router, writes } = build();
    const result = await code(
      call(
        router.createSecret,
        { name: "NOPE", value: "v" },
        { context: contextFor({ kind: "neither" }) },
      ),
    );
    expect(result).toBe("FORBIDDEN");
    expect(writes).toEqual([]);
  });

  it("rejects an existing name with CONFLICT and a bad rotation policy as BAD_REQUEST", async () => {
    const { router } = build();
    const context = contextFor({ kind: "global" });
    expect(
      await code(call(router.createSecret, { name: "OTHER", value: "v" }, { context })),
    ).toBe("CONFLICT");
    expect(
      await code(
        call(
          router.createSecret,
          { name: "NEW_ONE", value: "v", rotateEveryDays: 0 },
          { context },
        ),
      ),
    ).toBe("BAD_REQUEST");
  });
});

describe("secrets router: policy and rotation (idParam name)", () => {
  it("updateSecretPolicy: owner and global manager allowed, stranger denied, missing secret NOT_FOUND", async () => {
    const { router, rotations } = build();
    const input = { name: "OWNED", rotateEveryDays: 90 };
    await call(router.updateSecretPolicy, input, {
      context: contextFor({ kind: "team", grants: TEAM }),
    });
    await call(router.updateSecretPolicy, { name: "OTHER", rotateEveryDays: null }, {
      context: contextFor({ kind: "global" }),
    });
    expect(rotations).toEqual([
      { name: "OWNED", rotateEveryDays: 90 },
      { name: "OTHER", rotateEveryDays: null },
    ]);
    expect(
      await code(
        call(router.updateSecretPolicy, { name: "OTHER", rotateEveryDays: 10 }, {
          context: contextFor({ kind: "team", grants: TEAM }),
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await code(
        call(router.updateSecretPolicy, { name: "MISSING", rotateEveryDays: 10 }, {
          context: contextFor({ kind: "global" }),
        }),
      ),
    ).toBe("NOT_FOUND");
  });

  it("updateSecretPolicy: NOT_IMPLEMENTED without a policy store", async () => {
    const { router } = build({ withPolicyStore: false });
    expect(
      await code(
        call(router.updateSecretPolicy, { name: "OWNED", rotateEveryDays: 10 }, {
          context: contextFor({ kind: "global" }),
        }),
      ),
    ).toBe("NOT_IMPLEMENTED");
  });

  it("markSecretRotated stamps the injected clock; denied for a stranger", async () => {
    const { router, rotated } = build();
    const result = await call(
      router.markSecretRotated,
      { name: "OWNED" },
      { context: contextFor({ kind: "team", grants: TEAM }) },
    );
    expect(result.rotatedAt.toISOString()).toBe("2026-06-01T00:00:00.000Z");
    expect(rotated).toEqual(["OWNED"]);
    expect(
      await code(
        call(router.markSecretRotated, { name: "OTHER" }, {
          context: contextFor({ kind: "neither" }),
        }),
      ),
    ).toBe("FORBIDDEN");
  });
});

describe("secrets router: getSecretUsage visibility per principal", () => {
  const contributors = [
    contributorFor({
      sourceId: "healthcheck",
      references: [
        { secretName: "OWNED", objectId: "check-mine", objectName: "My check" },
        { secretName: "OWNED", objectId: "check-other", objectName: "Their check" },
      ],
    }),
  ];

  it("a global reader sees every reference by name", async () => {
    const { router } = build({ contributors });
    const usage = await call(router.getSecretUsage, undefined, {
      context: contextFor({ kind: "global" }),
    });
    expect(usage.references.map((r) => r.objectName).toSorted()).toEqual([
      "My check",
      "Their check",
    ]);
    expect(usage.hiddenCounts).toEqual({});
  });

  it("a team member sees only referencing objects they may read; the rest are counted, never named", async () => {
    const { router } = build({ contributors });
    const context = contextFor({
      kind: "team",
      grants: { owned: ["check-mine"], creator: false },
    });
    const usage = await call(router.getSecretUsage, undefined, { context });
    expect(usage.references.map((r) => r.objectName)).toEqual(["My check"]);
    expect(usage.hiddenCounts).toEqual({ OWNED: 1 });
    expect(JSON.stringify(usage)).not.toContain("Their check");
  });

  it("a service sees everything; a caller with no grant is denied", async () => {
    const { router } = build({ contributors });
    const usage = await call(router.getSecretUsage, undefined, {
      context: contextFor({ kind: "service" }),
    });
    expect(usage.references).toHaveLength(2);
    expect(
      await code(
        call(router.getSecretUsage, undefined, {
          context: contextFor({ kind: "neither" }),
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  it("reports a failing source as inaccessible instead of failing the call", async () => {
    const { router } = build({
      contributors: [contributorFor({ sourceId: "broken", references: [], fail: true })],
    });
    const usage = await call(router.getSecretUsage, undefined, {
      context: contextFor({ kind: "global" }),
    });
    expect(usage.inaccessibleSources).toEqual(["broken"]);
  });

  it("rejects an invalid secret name filter as BAD_REQUEST", async () => {
    const { router } = build({ contributors });
    expect(
      await code(
        call(router.getSecretUsage, { secretNames: ["not valid!"] }, {
          context: contextFor({ kind: "global" }),
        }),
      ),
    ).toBe("BAD_REQUEST");
  });
});

describe("secrets router: deleteSecret is blocked while in use", () => {
  const usedBy = (objectId: string) =>
    contributorFor({
      sourceId: "healthcheck",
      references: [{ secretName: "OWNED", objectId, objectName: "Orders DB" }],
    });

  it("deletes an unreferenced secret", async () => {
    const { router, names, changes } = build();
    await call(router.deleteSecret, { name: "OTHER" }, {
      context: contextFor({ kind: "global" }),
    });
    expect(names.has("OTHER")).toBe(false);
    expect(changes.at(-1)).toEqual({ name: "OTHER", change: "deleted" });
  });

  it("refuses with CONFLICT and names a reference the caller can read", async () => {
    const { router, names } = build({ contributors: [usedBy("check-1")] });
    const context = contextFor({ kind: "global" });
    let message = "";
    try {
      await call(router.deleteSecret, { name: "OWNED" }, { context });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("Orders DB");
    expect(names.has("OWNED")).toBe(true);
  });

  it("a hidden reference still blocks deletion and is never named", async () => {
    const { router, names } = build({ contributors: [usedBy("check-hidden")] });
    // The team owns the secret but not the referencing check.
    const context = contextFor({
      kind: "team",
      grants: { owned: ["OWNED"], creator: false },
    });
    let message = "";
    try {
      await call(router.deleteSecret, { name: "OWNED" }, { context });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("1 item(s) you cannot see");
    expect(message).not.toContain("Orders DB");
    expect(names.has("OWNED")).toBe(true);
  });

  it("force deletes even while referenced", async () => {
    const { router, names } = build({ contributors: [usedBy("check-1")] });
    await call(router.deleteSecret, { name: "OWNED", force: true }, {
      context: contextFor({ kind: "global" }),
    });
    expect(names.has("OWNED")).toBe(false);
  });

  it("an unreadable usage source blocks deletion until forced", async () => {
    const { router, names } = build({
      contributors: [contributorFor({ sourceId: "broken", references: [], fail: true })],
    });
    const context = contextFor({ kind: "global" });
    expect(
      await code(call(router.deleteSecret, { name: "OWNED" }, { context })),
    ).toBe("CONFLICT");
    expect(names.has("OWNED")).toBe(true);
    await call(router.deleteSecret, { name: "OWNED", force: true }, { context });
    expect(names.has("OWNED")).toBe(false);
  });

  it("denies a stranger and answers NOT_IMPLEMENTED on a read-through backend", async () => {
    const { router } = build();
    expect(
      await code(
        call(router.deleteSecret, { name: "OTHER" }, {
          context: contextFor({ kind: "team", grants: TEAM }),
        }),
      ),
    ).toBe("FORBIDDEN");
    const readThrough = build({ writable: false });
    expect(
      await code(
        call(readThrough.router.deleteSecret, { name: "OTHER" }, {
          context: contextFor({ kind: "global" }),
        }),
      ),
    ).toBe("NOT_IMPLEMENTED");
  });
});

describe("secrets router: backend configuration stays global (global: true)", () => {
  it("setBackendConfig and testBackend: global and service allowed, team member and stranger denied", async () => {
    const cases: Array<{ kind: Principal; allowed: boolean }> = [
      { kind: "global", allowed: true },
      { kind: "service", allowed: true },
      { kind: "team", allowed: false },
      { kind: "neither", allowed: false },
    ];
    for (const { kind, allowed } of cases) {
      const { router } = build();
      const context = contextFor({ kind, grants: TEAM });
      const set = await code(
        call(router.setBackendConfig, { activeBackend: testBackendId("local") }, { context }),
      );
      const test = await code(call(router.testBackend, {}, { context }));
      expect(set).toBe(allowed ? undefined : "FORBIDDEN");
      expect(test).toBe(allowed ? undefined : "FORBIDDEN");
    }
  });

  it("setBackendConfig rejects an unregistered backend and a non-configurable one", async () => {
    const { router } = build();
    const context = contextFor({ kind: "global" });
    expect(
      await code(
        call(router.setBackendConfig, { activeBackend: "ghost" }, { context }),
      ),
    ).toBe("BAD_REQUEST");
    expect(
      await code(
        call(
          router.setBackendConfig,
          {
            activeBackend: testBackendId("local"),
            config: { address: "https://vault.example", credential: "x" },
          },
          { context },
        ),
      ),
    ).toBe("BAD_REQUEST");
  });

  it("testBackend reports an unregistered backend without throwing", async () => {
    const { router } = build();
    const result = await call(router.testBackend, { backend: "ghost" }, {
      context: contextFor({ kind: "global" }),
    });
    expect(result.ok).toBe(false);
  });
});
