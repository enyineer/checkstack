import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import type { GitOpsLockService } from "@checkstack/backend-api";
import { healthCheckContract } from "@checkstack/healthcheck-common";
import { createHealthCheckRouter } from "./router";
import { createStubHealthCheckCache } from "./cache-test-stub";

/**
 * Behavioural proof of the GitOps lock per kind (Healthcheck configurations,
 * and the System a check is assigned to). The lock is declared as
 * `meta.gitops` on the contract and enforced by the framework (no handler
 * carries a check), so each case drives the REAL router through the
 * framework: a locked object is refused before the handler touches anything,
 * an unlocked one reaches the handler.
 */

const user = {
  type: "user" as const,
  id: "test-user",
  accessRules: ["*"],
  roles: ["admin"],
};

const CONFIG_ID = "11111111-1111-4111-8111-111111111111";
const SYSTEM_ID = "22222222-2222-4222-8222-222222222222";

interface LockedCase {
  procedure: keyof typeof healthCheckContract;
  kind: "Healthcheck" | "System";
  entityId: string;
  input: unknown;
}

/** Every health-check procedure that writes to a GitOps-managed object. */
const CASES: LockedCase[] = [
  { procedure: "updateConfiguration", kind: "Healthcheck", entityId: CONFIG_ID, input: { id: CONFIG_ID, body: { name: "Renamed" } } },
  { procedure: "deleteConfiguration", kind: "Healthcheck", entityId: CONFIG_ID, input: { id: CONFIG_ID } },
  { procedure: "pauseConfiguration", kind: "Healthcheck", entityId: CONFIG_ID, input: { id: CONFIG_ID } },
  { procedure: "resumeConfiguration", kind: "Healthcheck", entityId: CONFIG_ID, input: { id: CONFIG_ID } },
  {
    procedure: "associateSystem",
    kind: "System",
    entityId: SYSTEM_ID,
    input: { systemId: SYSTEM_ID, body: { configurationId: CONFIG_ID, enabled: true, satelliteIds: [], includeLocal: false } },
  },
  {
    procedure: "createAndAssign",
    kind: "System",
    entityId: SYSTEM_ID,
    input: {
      systemId: SYSTEM_ID,
      enabled: true,
      configuration: { name: "Ping", strategyId: "http", intervalSeconds: 60, config: {} },
    },
  },
  { procedure: "disassociateSystem", kind: "System", entityId: SYSTEM_ID, input: { systemId: SYSTEM_ID, configurationId: CONFIG_ID } },
  {
    procedure: "updateRetentionConfig",
    kind: "System",
    entityId: SYSTEM_ID,
    input: { systemId: SYSTEM_ID, configurationId: CONFIG_ID, retentionConfig: null },
  },
];

function buildRouter() {
  // A database that fails the test if a locked call reaches the handler.
  const touched = mock(() => {
    throw new Error("handler reached the database");
  });
  const database = new Proxy({}, { get: () => touched });
  const noop = mock(() => {});
  const router = createHealthCheckRouter({
    database: database as never,
    registry: {
      register: mock(),
      // Registered, so the createAndAssign case reaches past the id guard.
      getStrategy: mock(() => ({
        config: new Versioned({
          version: 1,
          schema: z.record(z.string(), z.unknown()),
        }),
      })),
      getStrategies: mock(() => []),
      getStrategiesWithMeta: mock(() => []),
    } as never,
    collectorRegistry: {
      register: mock(),
      getCollector: mock(),
      getCollectors: mock(() => []),
      getCollectorsForPlugin: mock(() => []),
    } as never,
    getEmitHook: () => undefined,
    cache: createStubHealthCheckCache(),
    settings: {} as never,
    catalogClient: {} as never,
    maintenanceClient: {} as never,
    logger: { debug: noop, info: noop, warn: noop, error: noop } as never,
  });
  return { router, touched };
}

function lockService({ locked }: { locked: boolean }) {
  const isLocked = mock(async () => locked);
  return { isLocked, service: { isLocked } as GitOpsLockService };
}

async function invoke({
  procedure,
  input,
  lock,
}: {
  procedure: keyof typeof healthCheckContract;
  input: unknown;
  lock: GitOpsLockService;
}) {
  const { router, touched } = buildRouter();
  const context = createMockRpcContext({ user, gitopsLock: lock });
  let error: unknown;
  try {
    await call(
      (router as unknown as Record<string, never>)[procedure],
      input as never,
      { context },
    );
  } catch (caught) {
    error = caught;
  }
  return { error: error as { code?: string; message?: string } | undefined, touched };
}

describe("health check GitOps lock", () => {
  it("every procedure declaring meta.gitops is covered by a case, and no case is stale", () => {
    const declared = Object.entries(healthCheckContract as Record<string, unknown>)
      .map(([name, definition]) => ({
        name,
        gitops: (definition as { "~orpc": { meta?: { gitops?: unknown } } })[
          "~orpc"
        ].meta?.gitops,
      }))
      .filter((entry) => entry.gitops !== undefined)
      .map((entry) => entry.name)
      .toSorted();
    expect(CASES.map((entry) => String(entry.procedure)).toSorted()).toEqual(
      declared,
    );
  });

  it("each case declares the kind and id the lock is checked on", () => {
    for (const entry of CASES) {
      const meta = (
        healthCheckContract[entry.procedure] as unknown as {
          "~orpc": { meta: { gitops: { kind: string; idParam: string } } };
        }
      )["~orpc"].meta;
      expect(meta.gitops.kind).toBe(entry.kind);
      expect((entry.input as Record<string, unknown>)[meta.gitops.idParam]).toBe(
        entry.entityId,
      );
    }
  });

  for (const kind of ["Healthcheck", "System"] as const) {
    describe(`${kind}`, () => {
      for (const entry of CASES.filter((c) => c.kind === kind)) {
        it(`${String(entry.procedure)}: refused with FORBIDDEN when locked, before the handler runs`, async () => {
          const lock = lockService({ locked: true });
          const { error, touched } = await invoke({
            procedure: entry.procedure,
            input: entry.input,
            lock: lock.service,
          });
          expect(error?.code).toBe("FORBIDDEN");
          expect(error?.message).toBe(
            `${kind} is managed by GitOps and cannot be modified manually.`,
          );
          expect(lock.isLocked).toHaveBeenCalledWith({
            kind,
            entityId: entry.entityId,
          });
          expect(touched).not.toHaveBeenCalled();
        });

        it(`${String(entry.procedure)}: reaches the handler when unlocked`, async () => {
          const lock = lockService({ locked: false });
          const { error } = await invoke({
            procedure: entry.procedure,
            input: entry.input,
            lock: lock.service,
          });
          // Anything but the lock refusal: the handler ran (and then failed on
          // the stub dependencies), which is all this case proves.
          expect(error?.message ?? "").not.toContain("managed by GitOps");
          expect(error?.code).not.toBe("BAD_REQUEST");
          expect(lock.isLocked).toHaveBeenCalledWith({
            kind,
            entityId: entry.entityId,
          });
        });
      }
    });
  }
});
