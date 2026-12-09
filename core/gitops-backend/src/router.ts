import { implement, ORPCError } from "@orpc/server";
import { z } from "zod";
import { autoAuthMiddleware, correlationMiddleware, encrypt, type RpcContext } from "@checkstack/backend-api";
import { gitopsContract, deriveSourceUrl } from "@checkstack/gitops-common";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { QueueManager } from "@checkstack/queue-api";
import type { SecretResolverService } from "@checkstack/secrets-backend";
import type { InternalEntityKindRegistry } from "./kind-registry";
import { triggerSyncForProvider, scheduleSyncForProvider, cancelSyncForProvider } from "./sync/sync-worker";
import * as schema from "./schema";
import { recordDeletion } from "./sync/reconciler";
import { listProvenanceEvents } from "./sync/provenance-events";
import { validateManifest } from "./manifest/validate-manifest";
import { eq, and, asc, count, inArray } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";

/**
 * Creates the GitOps router using contract-based implementation.
 *
 * Auth and access rules are automatically enforced via autoAuthMiddleware
 * based on the contract's meta.userType and meta.access.
 */
const os = implement(gitopsContract)
  .$context<RpcContext>()
  .use(correlationMiddleware)
  .use(autoAuthMiddleware);

export interface GitOpsRouterDeps {
  database: SafeDatabase<typeof schema>;
  queueManager: QueueManager;
  kindRegistry: InternalEntityKindRegistry;
  /** Central Secrets platform resolver (service-only). */
  secretResolver: SecretResolverService;
}

export const createGitOpsRouter = ({
  database: db,
  queueManager,
  kindRegistry,
  secretResolver,
}: GitOpsRouterDeps) => {
  // ─── Provenance ──────────────────────────────────────────────────────

  type ProviderMeta = {
    type: "github" | "gitlab";
    baseUrl: string | null;
  };

  const buildProviderLookup = async (): Promise<Map<string, ProviderMeta>> => {
    const providers = await db.select().from(schema.providers);
    const map = new Map<string, ProviderMeta>();
    for (const p of providers) {
      map.set(p.id, { type: p.type, baseUrl: p.baseUrl });
    }
    return map;
  };

  const decorateProvenance = (
    row: typeof schema.provenance.$inferSelect,
    providers: Map<string, ProviderMeta>,
  ) => {
    const provider = providers.get(row.providerId);
    const sourceUrl = provider
      ? deriveSourceUrl({
          providerType: provider.type,
          baseUrl: provider.baseUrl,
          repository: row.repository,
          filePath: row.filePath,
        })
      : null;
    return { ...row, warnings: row.warnings ?? [], sourceUrl };
  };

  const getProvenance = os.getProvenance.handler(async ({ input }) => {
    const conditions = [eq(schema.provenance.kind, input.kind)];

    if (input.entityName) {
      conditions.push(eq(schema.provenance.entityName, input.entityName));
    }
    if (input.entityId) {
      conditions.push(eq(schema.provenance.entityId, input.entityId));
    }

    const result = await db
      .select()
      .from(schema.provenance)
      .where(and(...conditions));
    const row = result[0];
    if (!row) return null;
    const providers = await buildProviderLookup();
    return decorateProvenance(row, providers);
  });

  /** Hard cap on the bulk lock lookup, see `listSyncedProvenance`. */
  const SYNCED_PROVENANCE_CAP = 5000;

  const listProvenance = os.listProvenance.handler(async ({ input }) => {
    const { limit, offset, status, providerId, kind } = input;
    const conditions = [
      status ? eq(schema.provenance.status, status) : undefined,
      providerId ? eq(schema.provenance.providerId, providerId) : undefined,
      kind ? eq(schema.provenance.kind, kind) : undefined,
    ].filter((c): c is NonNullable<typeof c> => c !== undefined);
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [countRow] = await db
      .select({ total: count() })
      .from(schema.provenance)
      .where(where);
    const rawRows = await db
      .select()
      .from(schema.provenance)
      .where(where)
      .orderBy(asc(schema.provenance.createdAt), asc(schema.provenance.id))
      .limit(limit)
      .offset(offset);
    const providers = await buildProviderLookup();
    return {
      items: rawRows.map((row) => decorateProvenance(row, providers)),
      total: countRow?.total ?? 0,
      limit,
      offset,
    };
  });

  const listSyncedProvenance = os.listSyncedProvenance.handler(
    async ({ input }) => {
      const conditions = [eq(schema.provenance.status, "synced")];
      if (input.kind) conditions.push(eq(schema.provenance.kind, input.kind));
      const rawRows = await db
        .select()
        .from(schema.provenance)
        .where(and(...conditions))
        .orderBy(asc(schema.provenance.createdAt), asc(schema.provenance.id))
        .limit(SYNCED_PROVENANCE_CAP + 1);
      const providers = await buildProviderLookup();
      const truncated = rawRows.length > SYNCED_PROVENANCE_CAP;
      return {
        items: rawRows
          .slice(0, SYNCED_PROVENANCE_CAP)
          .map((row) => decorateProvenance(row, providers)),
        truncated,
      };
    },
  );

  // ─── Provider Management ─────────────────────────────────────────────

  const listProviders = os.listProviders.handler(async () => {
    const rows = await db.select().from(schema.providers);
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      target: r.target,
      pathPattern: r.pathPattern,
      baseUrl: r.baseUrl,
      syncInterval: r.syncInterval,
      deletionPolicy: r.deletionPolicy,
      lastSyncAt: r.lastSyncAt,
      lastSyncError: r.lastSyncError,
      createdAt: r.createdAt,
    }));
  });

  const createProvider = os.createProvider.handler(async ({ input }) => {
    const id = uuidv4();
    const syncInterval = input.syncInterval ?? 300;
    await db.insert(schema.providers).values({
      id,
      type: input.type,
      target: input.target,
      pathPattern: input.pathPattern,
      baseUrl: input.baseUrl ?? null,  
      authToken: input.authToken ? encrypt(input.authToken) : null,  
      syncInterval,
      deletionPolicy: input.deletionPolicy ?? "orphan",
    });

    // Schedule recurring sync for the new provider
    await scheduleSyncForProvider({
      queueManager,
      providerId: id,
      syncIntervalSeconds: syncInterval,
    });

    return { id };
  });

  const updateProvider = os.updateProvider.handler(async ({ input }) => {
    const existing = await db
      .select()
      .from(schema.providers)
      .where(eq(schema.providers.id, input.id));

    if (!existing[0]) {
      throw new ORPCError("NOT_FOUND", {
        message: `Provider not found: ${input.id}`,
      });
    }

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (input.data.target !== undefined) updates.target = input.data.target;
    if (input.data.pathPattern !== undefined)
      updates.pathPattern = input.data.pathPattern;
    if (input.data.baseUrl !== undefined) updates.baseUrl = input.data.baseUrl;
    if (input.data.authToken !== undefined) {
      // null = explicitly clear token, string = encrypt and store
       
      updates.authToken = input.data.authToken ? encrypt(input.data.authToken) : null;
    }
    if (input.data.syncInterval !== undefined)
      updates.syncInterval = input.data.syncInterval;
    if (input.data.deletionPolicy !== undefined)
      updates.deletionPolicy = input.data.deletionPolicy;

    await db
      .update(schema.providers)
      .set(updates)
      .where(eq(schema.providers.id, input.id));

    // If syncInterval changed, reschedule the recurring job
    if (input.data.syncInterval !== undefined) {
      await scheduleSyncForProvider({
        queueManager,
        providerId: input.id,
        syncIntervalSeconds: input.data.syncInterval,
      });
    }

    return { success: true };
  });

  const deleteProvider = os.deleteProvider.handler(async ({ input }) => {
    const existing = await db
      .select()
      .from(schema.providers)
      .where(eq(schema.providers.id, input.id));

    if (!existing[0]) {
      throw new ORPCError("NOT_FOUND", {
        message: `Provider not found: ${input.id}`,
      });
    }

    // Provenance entries are cascade-deleted via FK constraint
    await db.delete(schema.providers).where(eq(schema.providers.id, input.id));

    // Cancel the recurring sync job
    await cancelSyncForProvider({
      queueManager,
      providerId: input.id,
    });

    return { success: true };
  });

  const triggerSync = os.triggerSync.handler(async ({ input }) => {
    // Verify provider exists
    const provider = await db
      .select()
      .from(schema.providers)
      .where(eq(schema.providers.id, input.providerId));

    if (!provider[0]) {
      throw new ORPCError("NOT_FOUND", {
        message: `Provider not found: ${input.providerId}`,
      });
    }

    // Dispatch one-off sync job via the queue
    await triggerSyncForProvider({
      queueManager,
      providerId: input.providerId,
    });

    return { success: true };
  });

  const confirmOrphanDeletion = os.confirmOrphanDeletion.handler(
    async ({ input }) => {
      const rows = await db
        .select()
        .from(schema.provenance)
        .where(eq(schema.provenance.id, input.provenanceId));

      const prov = rows[0];
      if (!prov) {
        throw new ORPCError("NOT_FOUND", {
          message: `Provenance entry not found: ${input.provenanceId}`,
        });
      }

      if (prov.status !== "orphaned") {
        throw new ORPCError("BAD_REQUEST", {
          message: "Only orphaned entities can be confirmed for deletion",
        });
      }

      // Call the kind's delete reconciler before removing provenance
      const kindDef = kindRegistry.getKind({
        apiVersion: prov.apiVersion,
        kind: prov.kind,
      });

      if (kindDef?.delete) {
        try {
          await kindDef.delete({
            entityName: prov.entityName,
            entityId: prov.entityId,
            context: {
              logger: {
                debug: () => {},
                info: () => {},
                warn: () => {},
                error: () => {},
              },
              resolveEntityRef: async () => {
                // eslint-disable-next-line unicorn/no-useless-undefined
                return undefined;
              },
              resolveSecretsBySchema: async <T>(params: { value: T; schema: z.ZodTypeAny }): Promise<{ resolved: T; warnings: string[] }> =>
                ({ resolved: params.value, warnings: [] }),
            },
          });
        } catch (deleteError) {
          throw new ORPCError("INTERNAL_SERVER_ERROR", {
            message: `Delete reconciler failed: ${deleteError}`,
          });
        }
      }

      await recordDeletion({ db, provenance: prov });
      await db
        .delete(schema.provenance)
        .where(eq(schema.provenance.id, input.provenanceId));

      return { success: true };
    },
  );

  const listProvenanceEventsHandler = os.listProvenanceEvents.handler(
    async ({ input }) => ({
      events: await listProvenanceEvents({
        db,
        kind: input.kind,
        entityIds: input.entityIds,
        limit: input.limit,
        before: input.before,
      }),
    }),
  );

  const dismissOrphan = os.dismissOrphan.handler(async ({ input }) => {
    const rows = await db
      .select()
      .from(schema.provenance)
      .where(eq(schema.provenance.id, input.provenanceId));

    if (!rows[0]) {
      throw new ORPCError("NOT_FOUND", {
        message: `Provenance entry not found: ${input.provenanceId}`,
      });
    }

    await db
      .delete(schema.provenance)
      .where(eq(schema.provenance.id, input.provenanceId));

    return { success: true };
  });

  const resolveSecret = os.resolveSecret.handler(async ({ input }) => {
    try {
      const value = await secretResolver.resolveSecret({ name: input.name });
      return { value };
    } catch {
      throw new ORPCError("NOT_FOUND", {
        message: `Secret not found: ${input.name}`,
      });
    }
  });

  // ─── Kind Registry ────────────────────────────────────────────────────

  const listKinds = os.listKinds.handler(async () => {
    return kindRegistry.describeKinds();
  });

  const getKind = os.getKind.handler(async ({ input }) => {
    const described = kindRegistry.describeKind({
      kind: input.kind,
      apiVersion: input.apiVersion,
    });
    if (!described) {
      const known = kindRegistry
        .getKinds()
        .map((definition) => definition.kind)
        .toSorted();
      throw new ORPCError("NOT_FOUND", {
        message: `Unknown kind "${input.kind}". Registered kinds: ${known.join(", ")}.`,
      });
    }
    return described;
  });

  const getKindVariant = os.getKindVariant.handler(async ({ input }) => {
    const described = kindRegistry.describeKind({ kind: input.kind });
    const variant = described?.specSchemaDocumentation.find(
      (candidate) =>
        candidate.fieldPath === input.fieldPath &&
        candidate.variantId === input.variantId,
    );
    if (!variant) {
      throw new ORPCError("NOT_FOUND", {
        message: `Kind "${input.kind}" has no variant "${input.variantId}" for field "${input.fieldPath}". List them with getKind.`,
      });
    }
    return variant;
  });

  // Read-only: looks at provenance and secret NAMES, writes nothing.
  const validateManifestHandler = os.validateManifest.handler(
    async ({ input }) => {
      const secretCache = new Map<string, boolean>();
      return validateManifest({
        content: input.content,
        kindRegistry,
        lookupProvenance: async ({ keys }) => {
          if (keys.length === 0) return [];
          const names = [...new Set(keys.map((k) => k.name))];
          const wanted = new Set(keys.map((k) => `${k.kind}::${k.name}`));
          const rows = await db
            .select()
            .from(schema.provenance)
            .where(inArray(schema.provenance.entityName, names));
          return rows
            .filter((row) => wanted.has(`${row.kind}::${row.entityName}`))
            .map((row) => ({
              kind: row.kind,
              entityId: row.entityId,
              entityName: row.entityName,
              status: row.status,
              lastSyncHash: row.lastSyncHash,
              providerId: row.providerId,
              repository: row.repository,
              filePath: row.filePath,
            }));
        },
        secretExists: async ({ name }) => {
          const cached = secretCache.get(name);
          if (cached !== undefined) return cached;
          let exists = true;
          try {
            await secretResolver.resolveSecret({ name });
          } catch {
            exists = false;
          }
          secretCache.set(name, exists);
          return exists;
        },
      });
    },
  );

  // ─── Build Router ────────────────────────────────────────────────────

  return os.router({
    getProvenance,
    listProvenance,
    listSyncedProvenance,
    listProviders,
    createProvider,
    updateProvider,
    deleteProvider,
    triggerSync,
    confirmOrphanDeletion,
    listProvenanceEvents: listProvenanceEventsHandler,
    dismissOrphan,
    resolveSecret,
    listKinds,
    getKind,
    getKindVariant,
    validateManifest: validateManifestHandler,
  });
};

export type GitOpsRouter = ReturnType<typeof createGitOpsRouter>;
