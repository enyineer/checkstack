import { describe, it, expect, mock } from "bun:test";
import { reconcileProvider } from "./reconciler";
import { createEntityKindRegistry } from "../kind-registry";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import { z } from "zod";
import { computeHash } from "./document-parser";

const DUMMY_YAML = `apiVersion: ${CHECKSTACK_API_VERSION}
kind: TestKind
metadata:
  name: test-entity
spec: {}`;

describe("GitOps reconciler accepts the v1alpha1 alias", () => {
  it("syncs a v1alpha1 manifest through the same kind and stores v1", async () => {
    const aliasYaml = DUMMY_YAML.replace(
      `apiVersion: ${CHECKSTACK_API_VERSION}`,
      "apiVersion: checkstack.io/v1alpha1",
    );
    const inserted: Array<Record<string, unknown>> = [];
    const mockDb = {
      select: () => mockDb,
      from: () => mockDb,
      where: async () => [],
      update: () => mockDb,
      set: () => mockDb,
      insert: () => mockDb,
      values: (row: Record<string, unknown>) => {
        inserted.push(row);
        return {
          onConflictDoUpdate: async () => [],
          then: (resolve: (rows: unknown[]) => unknown) => resolve([]),
        };
      },
      delete: () => mockDb,
      transaction: async (cb: (tx: unknown) => unknown) => cb(mockDb),
    } as never;

    const kindRegistry = createEntityKindRegistry();
    const reconcileMock = mock(async () => ({ entityId: "new-id" }));
    kindRegistry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "TestKind", label: "TestKind",
      specSchema: z.object({}),
      reconcile: reconcileMock,
    });

    const result = await reconcileProvider({
      providerId: "test-provider",
      providerType: "github",
      target: "test-target",
      pathPattern: "*.yaml",
      deletionPolicy: "orphan",
      db: mockDb,
      logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never,
      kindRegistry,
      secretStore: { resolve: async () => {} } as never,
      scraper: {
        discoverFiles: async () => ({ unread: [], files: [
          {
            repository: "repo",
            filePath: "test.yaml",
            branch: "main",
            content: aliasYaml,
          },
        ] }),
      },
    });

    // The alias resolved to the registered kind, so the sync created the object.
    expect(result.created).toBe(1);
    expect(reconcileMock).toHaveBeenCalledTimes(1);
    // Stored provenance is normalized to the current version, not the alias.
    const stored = inserted.filter(
      (row) => row.kind === "TestKind" && "apiVersion" in row,
    );
    expect(stored.length).toBeGreaterThan(0);
    for (const row of stored) {
      expect(row.apiVersion).toBe(CHECKSTACK_API_VERSION);
    }
  });
});

describe("GitOps reconciler fast-path retry logic", () => {
  it("skips reconciliation if file hash matches and status is synced", async () => {
    const hash = computeHash({ input: DUMMY_YAML });
    let whereCalls = 0;
    
    const mockDb = {
      select: () => mockDb,
      from: () => mockDb,
      where: async () => {
        whereCalls++;
        if (whereCalls === 1) { // existingProvenance lookup
          return [{
            id: "prov-1",
            status: "synced",
            lastSyncHash: hash,
            entityId: "real-id"
          }];
        }
        return [];
      },
      update: () => mockDb,
      set: () => mockDb,
      insert: () => mockDb,
      // An insert is awaited directly or upserts (a claim).
      values: () => ({
        onConflictDoUpdate: async () => [],
        then: (resolve: (rows: unknown[]) => unknown) => resolve([]),
      }),
      delete: () => mockDb,
      // Scoped-db contract: run a batched select+upsert group against the same
      // stubbed chains (mirrors withTransactionMock in test-utils-backend).
      transaction: async (cb: (tx: unknown) => unknown) => cb(mockDb),
    } as any;

    const kindRegistry = createEntityKindRegistry();
    const reconcileMock = mock(async () => ({ entityId: "new-id" }));
    kindRegistry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "TestKind", label: "TestKind",
      specSchema: z.object({}),
      reconcile: reconcileMock,
    });

    const result = await reconcileProvider({
      providerId: "test-provider",
      providerType: "github",
      target: "test-target",
      pathPattern: "*.yaml",
      deletionPolicy: "orphan",
      db: mockDb,
      logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as any,
      kindRegistry,
      secretStore: { resolve: async () => {} } as any,
      scraper: {
        discoverFiles: async () => ({ unread: [], files: [{
          repository: "repo",
          filePath: "test.yaml",
          branch: "main",
          content: DUMMY_YAML,
        }] }),
      },
    });

    // Should skip because hash matches and status is synced
    expect(result.unchanged).toBe(1);
    expect(result.updated).toBe(0);
    expect(result.created).toBe(0);
    expect(reconcileMock).not.toHaveBeenCalled();
  });

  it("retries reconciliation if file hash matches but status is error", async () => {
    const hash = computeHash({ input: DUMMY_YAML });
    let whereCalls = 0;
    
    const mockDb = {
      select: () => mockDb,
      from: () => mockDb,
      where: async () => {
        whereCalls++;
        if (whereCalls === 1) { // existingProvenance lookup
          return [{
            id: "prov-1",
            status: "error",
            lastSyncHash: hash,
            entityId: "pending-123"
          }];
        }
        return [];
      },
      update: () => mockDb,
      set: () => mockDb,
      insert: () => mockDb,
      // An insert is awaited directly or upserts (a claim).
      values: () => ({
        onConflictDoUpdate: async () => [],
        then: (resolve: (rows: unknown[]) => unknown) => resolve([]),
      }),
      delete: () => mockDb,
      // Scoped-db contract: run a batched select+upsert group against the same
      // stubbed chains (mirrors withTransactionMock in test-utils-backend).
      transaction: async (cb: (tx: unknown) => unknown) => cb(mockDb),
    } as any;

    const kindRegistry = createEntityKindRegistry();
    const reconcileMock = mock(async () => ({ entityId: "new-id" }));
    kindRegistry.register({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "TestKind", label: "TestKind",
      specSchema: z.object({}),
      reconcile: reconcileMock,
    });

    const result = await reconcileProvider({
      providerId: "test-provider",
      providerType: "github",
      target: "test-target",
      pathPattern: "*.yaml",
      deletionPolicy: "orphan",
      db: mockDb,
      logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as any,
      kindRegistry,
      secretStore: { resolve: async () => {} } as any,
      scraper: {
        discoverFiles: async () => ({ unread: [], files: [{
          repository: "repo",
          filePath: "test.yaml",
          branch: "main",
          content: DUMMY_YAML,
        }] }),
      },
    });

    // Should retry because status is error, even if hash matches. The
    // `pending-` placeholder never had an object, so the retry creates it.
    expect(result.unchanged).toBe(0);
    expect(result.created).toBe(1);
    expect(reconcileMock).toHaveBeenCalledTimes(1);
  });
});
