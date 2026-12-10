import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import type { GitOpsLockService, Logger } from "@checkstack/backend-api";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { catalogContract } from "@checkstack/catalog-common";
import { createCatalogRouter } from "./router";
import type { CatalogCache } from "./cache";

/**
 * Behavioural proof of the GitOps lock per kind. The lock is declared as
 * `meta.gitops` on the contract and enforced by the framework (no handler
 * carries a check), so each case drives the REAL router through the
 * framework: a locked object is refused before the handler touches anything,
 * an unlocked one reaches the handler.
 */

const passthroughCache = {
  wrapEntities: (loader: () => unknown) => loader(),
  wrapSystems: (loader: () => unknown) => loader(),
  wrapGroups: (loader: () => unknown) => loader(),
  wrapSystem: (_id: string, loader: () => unknown) => loader(),
  wrapGroupsForSystem: (_id: string, loader: () => unknown) => loader(),
  wrapViews: (loader: () => unknown) => loader(),
  wrapContacts: (_id: string, loader: () => unknown) => loader(),
  wrapLinks: (_id: string, loader: () => unknown) => loader(),
  invalidateTopology: async () => 0,
  invalidateViews: async () => 0,
  invalidateContacts: async () => {},
  invalidateLinks: async () => {},
  scope: {},
} as unknown as CatalogCache;

const user = {
  type: "user" as const,
  id: "test-user",
  accessRules: ["*"],
  roles: ["admin"],
};

interface LockedCase {
  procedure: keyof typeof catalogContract;
  kind: "System" | "Group" | "Environment";
  entityId: string;
  input: unknown;
}

/** Every catalog procedure that writes to a GitOps-managed object. */
const CASES: LockedCase[] = [
  { procedure: "updateSystem", kind: "System", entityId: "sys-1", input: { id: "sys-1", data: { name: "N" } } },
  { procedure: "deleteSystem", kind: "System", entityId: "sys-1", input: { id: "sys-1" } },
  { procedure: "addSystemContact", kind: "System", entityId: "sys-1", input: { systemId: "sys-1", type: "mailbox", email: "ops@example.com" } },
  { procedure: "removeSystemContact", kind: "System", entityId: "sys-1", input: { id: "c-1", systemId: "sys-1" } },
  { procedure: "addSystemLink", kind: "System", entityId: "sys-1", input: { systemId: "sys-1", url: "https://example.com" } },
  { procedure: "updateSystemLink", kind: "System", entityId: "sys-1", input: { id: "l-1", systemId: "sys-1", label: "L" } },
  { procedure: "removeSystemLink", kind: "System", entityId: "sys-1", input: { id: "l-1", systemId: "sys-1" } },
  { procedure: "addSystemToGroup", kind: "System", entityId: "sys-1", input: { systemId: "sys-1", groupId: "grp-1" } },
  { procedure: "removeSystemFromGroup", kind: "System", entityId: "sys-1", input: { systemId: "sys-1", groupId: "grp-1" } },
  { procedure: "setSystemEnvironments", kind: "System", entityId: "sys-1", input: { systemId: "sys-1", environmentIds: [] } },
  { procedure: "updateGroup", kind: "Group", entityId: "grp-1", input: { id: "grp-1", data: { name: "G" } } },
  { procedure: "deleteGroup", kind: "Group", entityId: "grp-1", input: { id: "grp-1" } },
  { procedure: "updateEnvironment", kind: "Environment", entityId: "env-1", input: { environmentId: "env-1", data: { name: "prod" } } },
  { procedure: "deleteEnvironment", kind: "Environment", entityId: "env-1", input: { environmentId: "env-1" } },
];

function buildRouter() {
  // A database that fails the test if a locked call reaches the handler.
  const touched = mock(() => {
    throw new Error("handler reached the database");
  });
  const database = new Proxy({}, { get: () => touched });
  const router = createCatalogRouter({
    database: database as never,
    notificationClient: {} as never,
    authClient: {} as never,
    pluginId: "test-catalog",
    cache: passthroughCache,
    logger: createMockLogger() as Logger,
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
  procedure: keyof typeof catalogContract;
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

describe("catalog GitOps lock", () => {
  it("every procedure declaring meta.gitops is covered by a case, and no case is stale", () => {
    const declared = Object.entries(catalogContract as Record<string, unknown>)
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
        catalogContract[entry.procedure] as unknown as {
          "~orpc": { meta: { gitops: { kind: string; idParam: string } } };
        }
      )["~orpc"].meta;
      expect(meta.gitops.kind).toBe(entry.kind);
      expect((entry.input as Record<string, unknown>)[meta.gitops.idParam]).toBe(
        entry.entityId,
      );
    }
  });

  for (const kind of ["System", "Group", "Environment"] as const) {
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
          const { error, touched } = await invoke({
            procedure: entry.procedure,
            input: entry.input,
            lock: lock.service,
          });
          // Anything but the lock refusal: here the handler ran far enough to
          // hit the failing database.
          expect(error?.message ?? "").not.toContain("managed by GitOps");
          expect(lock.isLocked).toHaveBeenCalledWith({
            kind,
            entityId: entry.entityId,
          });
          expect(touched).toHaveBeenCalled();
        });
      }
    });
  }
});
