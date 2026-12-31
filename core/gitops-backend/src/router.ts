import { decrypt, encrypt } from "@checkstack/backend-api/host";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import {
  configValidationError,
  implementContract,
  notFound,
  withScopedTransaction,
} from "@checkstack/backend-api";
import {
  CHECKSTACK_NAMESPACE,
  entityKeyOf,
  gitopsContract,
  namespaceOf,
  parseProviderConfig,
  qualifiedKindName,
} from "@checkstack/gitops-common";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { QueueManager } from "@checkstack/queue-api";
import type { SecretResolverService } from "@checkstack/secrets-backend";
import type { InternalEntityKindRegistry } from "./kind-registry";
import {
  describeProviderTypes,
  secretFieldsOf,
  type GitOpsProviderTypeRegistry,
} from "./provider-types";
import {
  currentConfigVersion,
  migrateStoredConfig,
  publicProviderConfig,
  resolveProviderConfig,
  serializeProviderConfig,
} from "./provider-config";
import { assertProviderSecretUse } from "./provider-secret-access";
import { detachObjects } from "./sync/detached-objects";
import { triggerSyncForProvider, scheduleSyncForProvider, cancelSyncForProvider } from "./sync/sync-worker";
import * as schema from "./schema";
import { managedEntityOf } from "./sync/managed-entity";
import { missingKindMessage, recordDeletion } from "./sync/reconciler";
import { listProvenanceEvents } from "./sync/provenance-events";
import { validateManifest } from "./manifest/validate-manifest";
import { eq, and, asc, count, inArray, notLike, sql } from "drizzle-orm";
import type { AccessRule, Logger } from "@checkstack/common";
import { extractErrorMessage, resolveText } from "@checkstack/common";
import {
  filterVisibleEntityIds,
  isProvenanceRowVisible,
  provenanceVisibilitySql,
  resolveProvenanceVisibility,
} from "./provenance-visibility";
import { CLAIM_ENTITY_ID_PREFIX, hasObjectId } from "./sync/provenance-event.logic";
import { v4 as uuidv4 } from "uuid";

/**
 * Creates the GitOps router using contract-based implementation.
 *
 * Auth and access rules are automatically enforced via autoAuthMiddleware
 * based on the contract's meta.userType and meta.access.
 */
const os = implementContract(gitopsContract);

export interface GitOpsRouterDeps {
  database: SafeDatabase<typeof schema>;
  queueManager: QueueManager;
  kindRegistry: InternalEntityKindRegistry;
  /** Registered repository provider types (GitHub, GitLab, ...). */
  providerTypes: GitOpsProviderTypeRegistry;
  /** Central Secrets platform resolver (service-only). */
  secretResolver: SecretResolverService;
  /** Logger handed to a provider type's preview run. */
  logger: Logger;
  /** A provider was deleted (its "GitOps sync failing" problems go with it). */
  onProviderDeleted?: (args: { providerId: string }) => Promise<void>;
}

export const createGitOpsRouter = ({
  database: db,
  queueManager,
  kindRegistry,
  providerTypes,
  secretResolver,
  logger,
  onProviderDeleted,
}: GitOpsRouterDeps) => {
  // ─── Provenance ──────────────────────────────────────────────────────

  /**
   * Each registered kind's read rule (registration is complete by now), keyed
   * by namespace and kind: another namespace's `System` never gets ours.
   */
  const readRules = (): Map<string, AccessRule> => {
    const rules = new Map<string, AccessRule>();
    for (const definition of kindRegistry.getKinds()) {
      if (definition.readAccess) {
        const name = qualifiedKindName({
          namespace: namespaceOf(definition.apiVersion),
          kind: definition.kind,
        });
        rules.set(name, definition.readAccess);
      }
    }
    return rules;
  };

  type ProviderMeta = {
    type: string;
    baseUrl: string | null;
    target: string;
    config: Record<string, unknown>;
  };

  const buildProviderLookup = async (): Promise<Map<string, ProviderMeta>> => {
    const providers = await db.select().from(schema.providers);
    const map = new Map<string, ProviderMeta>();
    for (const p of providers) {
      const type = providerTypes.get(p.type);
      map.set(p.id, {
        type: p.type,
        baseUrl: p.baseUrl,
        target: p.target,
        // The type-specific config with secret fields dropped: safe to pass to
        // a deep-link builder. An uninstalled type contributes no config.
        config: type
          ? publicProviderConfig({
              type,
              config: await migrateStoredConfig({
                type,
                config: p.config,
                version: p.configVersion,
              }),
            })
          : {},
      });
    }
    return map;
  };

  const decorateProvenance = (
    row: typeof schema.provenance.$inferSelect,
    providers: Map<string, ProviderMeta>,
  ) => {
    const provider = providers.get(row.providerId);
    const sourceUrl = provider
      ? (providerTypes.get(provider.type)?.sourceUrl?.({
          baseUrl: provider.baseUrl,
          target: provider.target,
          config: provider.config,
          repository: row.repository,
          filePath: row.filePath,
        }) ?? null)
      : null;
    return { ...row, warnings: row.warnings ?? [], sourceUrl };
  };

  const getProvenance = os.getProvenance.handler(async ({ input, context }) => {
    const namespace = input.namespace ?? CHECKSTACK_NAMESPACE;
    const visibility = await resolveProvenanceVisibility({
      context,
      readRules: readRules(),
      kinds: [qualifiedKindName({ namespace, kind: input.kind })],
    });
    const conditions = [
      eq(schema.provenance.namespace, namespace),
      eq(schema.provenance.kind, input.kind),
    ];

    if (input.entityName) {
      conditions.push(eq(schema.provenance.entityName, input.entityName));
    }
    if (input.entityId) {
      conditions.push(eq(schema.provenance.entityId, input.entityId));
    }

    // Provenance is provider-scoped: a name another provider also declares
    // has a conflict row too. The OWNER row (a real object id) comes first.
    const result = await db
      .select()
      .from(schema.provenance)
      .where(and(...conditions))
      .orderBy(
        sql`(${schema.provenance.entityId} LIKE 'pending-%' OR ${schema.provenance.entityId} LIKE 'claimed-%')`,
        asc(schema.provenance.createdAt),
      );
    const row = result.find((candidate) =>
      isProvenanceRowVisible({ visibility, row: candidate }),
    );
    if (!row) return null;
    const providers = await buildProviderLookup();
    return decorateProvenance(row, providers);
  });

  /** Hard cap on the bulk lock lookup, see `listSyncedProvenance`. */
  const SYNCED_PROVENANCE_CAP = 5000;

  const listProvenance = os.listProvenance.handler(async ({ input, context }) => {
    const { limit, offset, status, providerId, kind } = input;
    // A kind name alone means Checkstack's kind.
    const namespace = input.namespace ?? (kind ? CHECKSTACK_NAMESPACE : undefined);
    const visibility = await resolveProvenanceVisibility({
      context,
      readRules: readRules(),
      ...(kind && namespace
        ? { kinds: [qualifiedKindName({ namespace, kind })] }
        : {}),
    });
    const conditions = [
      provenanceVisibilitySql({ visibility }),
      status ? eq(schema.provenance.status, status) : undefined,
      providerId ? eq(schema.provenance.providerId, providerId) : undefined,
      kind ? eq(schema.provenance.kind, kind) : undefined,
      namespace ? eq(schema.provenance.namespace, namespace) : undefined,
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
    async ({ input, context }) => {
      const { kind } = input;
      const namespace = input.namespace ?? (kind ? CHECKSTACK_NAMESPACE : undefined);
      const visibility = await resolveProvenanceVisibility({
        context,
        readRules: readRules(),
        ...(kind && namespace
          ? { kinds: [qualifiedKindName({ namespace, kind })] }
          : {}),
      });
      const visible = provenanceVisibilitySql({ visibility });
      // Every row that names an object, whatever its last sync did: the object
      // is locked as long as a repository manages it.
      const conditions = [
        notLike(schema.provenance.entityId, "pending-%"),
        notLike(schema.provenance.entityId, `${CLAIM_ENTITY_ID_PREFIX}%`),
      ];
      if (visible) conditions.push(visible);
      if (kind) conditions.push(eq(schema.provenance.kind, kind));
      if (namespace) conditions.push(eq(schema.provenance.namespace, namespace));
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

  const listProviderTypes = os.listProviderTypes.handler(async () =>
    describeProviderTypes(providerTypes),
  );

  const listProviders = os.listProviders.handler(async () => {
    const rows = await db.select().from(schema.providers);
    return Promise.all(rows.map(async (r) => {
      const type = providerTypes.get(r.type);
      return {
        id: r.id,
        type: r.type,
        ...(type?.icon === undefined ? {} : { typeIcon: type.icon }),
        target: r.target,
        pathPattern: r.pathPattern,
        baseUrl: r.baseUrl,
        hasAuthToken: r.authToken !== null && r.authToken !== "",
        syncInterval: r.syncInterval,
        deletionPolicy: r.deletionPolicy,
        config: type
          ? publicProviderConfig({
              type,
              config: await migrateStoredConfig({
                type,
                config: r.config,
                version: r.configVersion,
              }),
            })
          : {},
        lastSyncAt: r.lastSyncAt,
        lastSyncError: r.lastSyncError,
        createdAt: r.createdAt,
      };
    }));
  });

  /** Validate a config against its provider type's form (every issue at once). */
  const parseConfig = ({ type, config }: { type: string; config: Record<string, unknown> }) => {
    const providerType = providerTypes.get(type);
    if (!providerType) {
      throw new ORPCError("BAD_REQUEST", {
        message: `Unknown provider type "${type}". Available: ${providerTypes
          .list()
          .map((entry) => entry.id)
          .join(", ")}.`,
      });
    }
    const parsed = parseProviderConfig({
      form: providerType.configForm,
      config,
      secretFields: secretFieldsOf({ type: providerType }),
    });
    if (!parsed.ok) {
      throw configValidationError({ what: `${resolveText(providerType.label)} provider config`, issues: parsed.issues });
    }
    return { providerType, ...parsed };
  };

  const createProvider = os.createProvider.handler(async ({ input }) => {
    const { providerType, value, token, extra, secrets } = parseConfig({
      type: input.type,
      config: input.config,
    });
    const id = uuidv4();
    await db.insert(schema.providers).values({
      id,
      type: input.type,
      target: value.target,
      pathPattern: value.pathPattern,
      baseUrl: value.baseUrl ?? null,
      authToken: token.action === "replace" ? encrypt(token.token) : null,
      syncInterval: value.syncInterval,
      deletionPolicy: value.deletionPolicy,
      config: serializeProviderConfig({
        type: providerType,
        extra,
        secrets,
        existing: undefined,
      }),
      configVersion: currentConfigVersion({ type: providerType }),
    });

    // Schedule recurring sync for the new provider
    await scheduleSyncForProvider({
      queueManager,
      providerId: id,
      syncIntervalSeconds: value.syncInterval,
    });

    return { id };
  });

  const updateProvider = os.updateProvider.handler(async ({ input, context }) => {
    const existing = await db
      .select()
      .from(schema.providers)
      .where(eq(schema.providers.id, input.id));

    const current = existing[0];
    if (!current) {
      throw notFound({ what: "Provider", id: input.id });
    }

    // The whole config is replaced; only the token is kept when omitted.
    const { providerType, value, token, extra, secrets } = parseConfig({
      type: current.type,
      config: input.config,
    });
    // An older stored shape is carried forward first, so the update writes the
    // whole config at the type's current version.
    const storedConfig = await migrateStoredConfig({
      type: providerType,
      config: current.config,
      version: current.configVersion,
    });
    assertProviderSecretUse({
      what: `${resolveText(providerType.label)} provider config`,
      principal: context.user,
      type: providerType,
      stored: {
        target: current.target,
        baseUrl: current.baseUrl,
        authToken: current.authToken,
        config: storedConfig,
      },
      incoming: input.config,
      value,
    });
    await db
      .update(schema.providers)
      .set({
        updatedAt: new Date(),
        target: value.target,
        pathPattern: value.pathPattern,
        baseUrl: value.baseUrl ?? null,
        syncInterval: value.syncInterval,
        deletionPolicy: value.deletionPolicy,
        config: serializeProviderConfig({
          type: providerType,
          extra,
          secrets,
          existing: storedConfig,
        }),
        configVersion: currentConfigVersion({ type: providerType }),
        ...(token.action === "keep"
          ? {}
          : { authToken: token.action === "replace" ? encrypt(token.token) : null }),
      })
      .where(eq(schema.providers.id, input.id));

    if (value.syncInterval !== current.syncInterval) {
      await scheduleSyncForProvider({
        queueManager,
        providerId: input.id,
        syncIntervalSeconds: value.syncInterval,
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
      throw notFound({ what: "Provider", id: input.id });
    }

    // The provenance rows go with the provider (foreign key), the objects stay:
    // remember them, so the repository gets them back when it is added again.
    await withScopedTransaction({
      db,
      run: async (tx) => {
        const rows = await tx
          .select()
          .from(schema.provenance)
          .where(eq(schema.provenance.providerId, input.id));
        await detachObjects({ db: tx, rows });
        await tx.delete(schema.providers).where(eq(schema.providers.id, input.id));
      },
    });

    // Cancel the recurring sync job
    await cancelSyncForProvider({
      queueManager,
      providerId: input.id,
    });
    await onProviderDeleted?.({ providerId: input.id });

    return { success: true };
  });

  const triggerSync = os.triggerSync.handler(async ({ input }) => {
    // Verify provider exists
    const provider = await db
      .select()
      .from(schema.providers)
      .where(eq(schema.providers.id, input.providerId));

    if (!provider[0]) {
      throw notFound({ what: "Provider", id: input.providerId });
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
        throw notFound({ what: "Provenance entry", id: input.provenanceId });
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

      // Without its plugin the object cannot be deleted: keep the record.
      if (!kindDef && hasObjectId(prov.entityId)) {
        throw new ORPCError("CONFLICT", {
          message: missingKindMessage({ kind: qualifiedKindName(prov) }),
        });
      }

      // A `pending-` placeholder never created an object: there is nothing for
      // the kind to delete (and its id is not a valid object id).
      if (kindDef?.delete && hasObjectId(prov.entityId)) {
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
    async ({ input, context }) => {
      const namespace = input.namespace ?? CHECKSTACK_NAMESPACE;
      const visibility = await resolveProvenanceVisibility({
        context,
        readRules: readRules(),
        kinds: [qualifiedKindName({ namespace, kind: input.kind })],
      });
      const entityIds = filterVisibleEntityIds({
        visibility,
        namespace,
        kind: input.kind,
        entityIds: input.entityIds,
      });
      if (entityIds.length === 0) return { events: [] };
      return {
        events: await listProvenanceEvents({
          db,
          namespace,
          kind: input.kind,
          entityIds,
          limit: input.limit,
          before: input.before,
        }),
      };
    },
  );

  const dismissOrphan = os.dismissOrphan.handler(async ({ input }) => {
    const rows = await db
      .select()
      .from(schema.provenance)
      .where(eq(schema.provenance.id, input.provenanceId));

    if (!rows[0]) {
      throw notFound({ what: "Provenance entry", id: input.provenanceId });
    }

    // The object stays. Remember it, so a file that comes back continues with it.
    await withScopedTransaction({
      db,
      run: async (tx) => {
        // Only a row that is still an orphan now: a sync may have found its
        // file again in the meantime.
        const removed = await tx
          .delete(schema.provenance)
          .where(
            and(
              eq(schema.provenance.id, input.provenanceId),
              eq(schema.provenance.status, "orphaned"),
            ),
          )
          .returning();
        if (removed.length === 0) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Only orphaned entities can be dismissed",
          });
        }
        await detachObjects({ db: tx, rows: removed });
      },
    });

    return { success: true };
  });

  const resolveSecret = os.resolveSecret.handler(async ({ input }) => {
    try {
      const value = await secretResolver.resolveSecret({ name: input.name });
      return { value };
    } catch {
      throw notFound({ what: "Secret", id: input.name });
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
        .map((definition) =>
          qualifiedKindName({
            namespace: namespaceOf(definition.apiVersion),
            kind: definition.kind,
          }),
        )
        .toSorted();
      throw notFound({
        what: "Kind",
        message: `Unknown kind "${input.kind}". Registered kinds: ${known.join(", ")}.`,
      });
    }
    return described;
  });

  const getKindVariant = os.getKindVariant.handler(async ({ input }) => {
    const described = kindRegistry.describeKind({
      kind: input.kind,
      apiVersion: input.apiVersion,
    });
    const variant = described?.specSchemaDocumentation.find(
      (candidate) =>
        candidate.fieldPath === input.fieldPath &&
        candidate.variantId === input.variantId,
    );
    if (!variant) {
      throw notFound({
        what: "Kind",
        message: `Kind "${input.kind}" has no variant "${input.variantId}" for field "${input.fieldPath}". List them with getKind.`,
      });
    }
    return variant;
  });

  // Read-only: looks at provenance and secret NAMES, writes nothing.
  const validateManifestHandler = os.validateManifest.handler(
    async ({ input, context }) => {
      const visibility = await resolveProvenanceVisibility({
        context,
        readRules: readRules(),
      });
      const secretCache = new Map<string, boolean>();
      return validateManifest({
        content: input.content,
        kindRegistry,
        lookupProvenance: async ({ keys }) => {
          if (keys.length === 0) return [];
          const names = [...new Set(keys.map((k) => k.name))];
          const wanted = new Set(keys.map((k) => entityKeyOf(k)));
          const rows = await db
            .select()
            .from(schema.provenance)
            .where(inArray(schema.provenance.entityName, names));
          return (
            rows
              .filter((row) =>
                wanted.has(entityKeyOf({ ...row, name: row.entityName })),
              )
              // Never reveal provenance of an object the caller cannot read.
              .filter((row) => isProvenanceRowVisible({ visibility, row }))
          );
        },
        lookupDetached: async ({ keys }) => {
          if (keys.length === 0) return [];
          const names = [...new Set(keys.map((k) => k.name))];
          const wanted = new Set(keys.map((k) => entityKeyOf(k)));
          const rows = await db
            .select()
            .from(schema.detachedObjects)
            .where(inArray(schema.detachedObjects.entityName, names));
          return rows
            .filter((row) =>
              wanted.has(entityKeyOf({ ...row, name: row.entityName })),
            )
            .filter((row) => isProvenanceRowVisible({ visibility, row }));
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

  /**
   * A dry run of a provider sync (plan v2): run the provider type's own
   * `preview` with the same runtime config (and decrypted secrets) a real sync
   * uses, so an admin sees what a sync would create, update and orphan without
   * anything being written. The plan is the type's own JSON; a type without a
   * preview reports `supported: false`.
   */
  const previewProviderSync = os.previewProviderSync.handler(async ({ input }) => {
    const [provider] = await db
      .select()
      .from(schema.providers)
      .where(eq(schema.providers.id, input.providerId));
    if (!provider) {
      throw notFound({ what: "Provider", id: input.providerId });
    }
    const providerType = providerTypes.get(provider.type);
    if (!providerType) {
      return {
        supported: false,
        ok: false,
        plan: null,
        error: `Provider type "${provider.type}" is not installed.`,
      };
    }
    if (!providerType.preview) {
      return {
        supported: false,
        ok: false,
        plan: null,
        error: `${resolveText(providerType.label)} has no preview.`,
      };
    }

    let authToken: string | undefined;
    if (provider.authToken) {
      try {
        authToken = decrypt(provider.authToken);
      } catch {
        return {
          supported: true,
          ok: false,
          plan: null,
          error: "The stored access token could not be read. Save it again.",
        };
      }
    }
    const config = resolveProviderConfig({
      type: providerType,
      config: await migrateStoredConfig({
        type: providerType,
        config: provider.config,
        version: provider.configVersion,
      }),
    });
    const managed = await db
      .select({
        entityName: schema.provenance.entityName,
        entityTitle: schema.provenance.entityTitle,
        lastSyncHash: schema.provenance.lastSyncHash,
        status: schema.provenance.status,
      })
      .from(schema.provenance)
      .where(eq(schema.provenance.providerId, provider.id));

    try {
      const plan = await providerType.preview({
        target: provider.target,
        pathPattern: provider.pathPattern,
        ...(authToken === undefined ? {} : { authToken }),
        ...(provider.baseUrl === null ? {} : { baseUrl: provider.baseUrl }),
        config,
        managedEntities: managed.map((row) => managedEntityOf(row)),
        logger,
      });
      const planObject = z.record(z.string(), z.unknown()).parse(structuredClone(plan));
      return { supported: true, ok: true, plan: planObject, error: null };
    } catch (error) {
      return {
        supported: true,
        ok: false,
        plan: null,
        error: extractErrorMessage(error),
      };
    }
  });

  /**
   * A provider's runtime config with secrets decrypted (service only), for a
   * provider's own post-sync work (for example the Backstage team sync reading
   * the catalog). A user-facing preview runs inside GitOps instead.
   */
  const getProviderRuntimeConfig = os.getProviderRuntimeConfig.handler(async ({ input }) => {
    const [provider] = await db
      .select()
      .from(schema.providers)
      .where(eq(schema.providers.id, input.providerId));
    if (!provider) {
      throw notFound({ what: "Provider", id: input.providerId });
    }
    const providerType = providerTypes.get(provider.type);
    let authToken: string | null = null;
    if (provider.authToken) {
      try {
        authToken = decrypt(provider.authToken);
      } catch {
        authToken = null;
      }
    }
    return {
      type: provider.type,
      target: provider.target,
      pathPattern: provider.pathPattern,
      baseUrl: provider.baseUrl,
      config: providerType
        ? resolveProviderConfig({
            type: providerType,
            config: await migrateStoredConfig({
              type: providerType,
              config: provider.config,
              version: provider.configVersion,
            }),
          })
        : {},
      authToken,
    };
  });

  return os.router({
    getProvenance,
    listProvenance,
    listSyncedProvenance,
    listProviderTypes,
    listProviders,
    previewProviderSync,
    getProviderRuntimeConfig,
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
