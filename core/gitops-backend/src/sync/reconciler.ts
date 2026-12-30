import { findUnknownFields } from "../manifest/unknown-fields";
import type { SafeDatabase } from "@checkstack/backend-api";
import { extractErrorMessage, toJsonSchema, type Logger } from "@checkstack/common";
import { withScopedTransaction } from "@checkstack/backend-api";
import type { EntityEnvelope } from "@checkstack/gitops-common";
import {
  allowsDeprecatedSpelling,
  CHECKSTACK_API_VERSION,
  entityKeyOf,
  formatDeprecationWarning,
  isDeprecationWarning,
  namespaceOf,
  normalizeApiVersion,
  qualifiedKindName,
  type DeprecatedSpelling,
} from "@checkstack/gitops-common";
import { collectSecretNames } from "@checkstack/secrets-common";
import { z } from "zod";
import type { InternalEntityKindRegistry } from "../kind-registry";
import type { SecretStore } from "../secret-resolver";
import type { DiscoveredFile, Scraper, FetchFn } from "@checkstack/gitops-backend-api";
import {
  brokenFileOf,
  collectDocuments,
  describeSyncProblems,
  type SyncIssue,
} from "./collect-documents";
import { adoptDetachedObject, findDetachedObject } from "./detached-objects";
import { createReferenceIndex, type ReferenceIndex, type ResolvedRefs } from "./reference-index";
import { runKindValidation } from "../manifest/kind-validation";
import {
  DependencyCycleError,
  sortEntitiesByDependency,
  type CollectedEntity,
} from "./sort-entities";
import { resolveSecretsBySchema } from "../secret-resolver";
import * as schema from "../schema";
import { eq, and, ne, notLike } from "drizzle-orm";
import type { SyncLocks } from "./sync-locks";
import {
  CLAIM_ENTITY_ID_PREFIX,
  decideProvenanceEvent,
  hasObjectId,
  isPendingEntityId,
  previousHashOf,
} from "./provenance-event.logic";
import {
  appendProvenanceEvent,
  type NewProvenanceEvent,
} from "./provenance-events";
import { v4 as uuidv4 } from "uuid";

type Db = SafeDatabase<typeof schema>;

/** `listProviders` returns at most this much of `lastSyncError`. */
const MAX_SYNC_ERROR_LENGTH = 10_000;

// ─── Types ─────────────────────────────────────────────────────────────────

interface ReconcileProviderParams {
  providerId: string;
  providerType: string;
  target: string;
  pathPattern: string;
  authToken?: string;
  baseUrl?: string;
  /** The provider's type-specific config, with secret fields decrypted. */
  config?: Record<string, unknown>;
  deletionPolicy: "orphan" | "auto";
  db: Db;
  logger: Logger;
  kindRegistry: InternalEntityKindRegistry;
  secretStore: SecretStore;
  scraper: Scraper;
  fetchFn?: FetchFn;
  /**
   * Serializes taking ownership of one identity across providers (see
   * `SyncLocks.withClaim`). Omitted only in tests that run one provider.
   */
  withClaim?: SyncLocks["withClaim"];
}

interface ReconcileResult {
  created: number;
  updated: number;
  unchanged: number;
  orphaned: number;
  deleted: number;
  errors: number;
  /**
   * Set when part of the source could not be read: what was read is applied,
   * nothing is removed, and the sync counts as failing.
   */
  unreadError?: string;
}

// ─── Main Reconciler ───────────────────────────────────────────────────────

/** The kind of an entity as people read it (`System`, `acme.com/System`). */
const kindNameOf = ({ apiVersion, kind }: { apiVersion: string; kind: string }) =>
  qualifiedKindName({ namespace: namespaceOf(apiVersion), kind });

/** What identifies an entity's rows. */
const identityOf = (entity: EntityEnvelope) => ({
  namespace: namespaceOf(entity.apiVersion),
  kind: entity.kind,
  entityName: entity.metadata.name,
});

const whereProvenanceIdentity = ({
  namespace,
  kind,
  entityName,
}: {
  namespace: string;
  kind: string;
  entityName: string;
}) =>
  and(
    eq(schema.provenance.namespace, namespace),
    eq(schema.provenance.kind, kind),
    eq(schema.provenance.entityName, entityName),
  );

/**
 * Runs a full reconciliation cycle for a single provider:
 * 1. Scrape files from the Git provider
 * 2. Parse YAML → entity envelopes (old spellings read into the current form),
 *    one document per identity
 * 3. For each entity: validate → resolve secrets → reconcile → update provenance
 * 4. Detect orphans (provenance entries not seen in this sync), unless a file
 *    could not be read or parsed
 *
 * Throws when the source as a whole cannot be read. The caller records that on
 * the provider (see `updateProviderSyncStatus`).
 */
export async function reconcileProvider(
  params: ReconcileProviderParams,
): Promise<ReconcileResult> {
  const {
    providerId,
    target,
    pathPattern,
    authToken,
    baseUrl,
    config,
    deletionPolicy,
    db,
    logger,
    kindRegistry,
    secretStore,
    scraper,
    fetchFn,
    withClaim,
  } = params;

  const result: ReconcileResult = {
    created: 0,
    updated: 0,
    unchanged: 0,
    orphaned: 0,
    deleted: 0,
    errors: 0,
  };

  // 1. Scrape
  const discovery = await scraper.discoverFiles({
    target,
    pathPattern,
    authToken,
    baseUrl,
    config,
    logger,
    fetch: fetchFn,
  });

  logger.debug(
    `Reconciler: scraped ${discovery.files.length} file(s) from provider ${providerId}`,
  );

  // 2. Collect the documents to apply from all files
  const { entities, seenEntityKeys, unread, broken, foreign, conflicts } = await collectDocuments({
    discovery,
    loadProvenance: () => loadProviderProvenance({ db, providerId }),
    isCheckstackKind: (kind) =>
      kindRegistry.getKind({ apiVersion: CHECKSTACK_API_VERSION, kind }) !== undefined,
  });
  for (const { repository, filePath, message } of [...unread, ...broken, ...foreign, ...conflicts]) {
    logger.error(
      `Reconciler: ${filePath === undefined ? repository : `${repository}/${filePath}`}: ${message}`,
    );
    result.errors++;
  }

  /** Objects that failed, named on the provider's last sync error. */
  const failed: SyncIssue[] = [];
  const recordFailure = async ({
    entry: { entity, contentHash, file, secretRefs, deprecations },
    error,
  }: {
    entry: CollectedEntity;
    error: unknown;
  }) => {
    logger.error(
      `Reconciler: error reconciling ${kindNameOf(entity)} "${entity.metadata.name}" from ${file.repository}/${file.filePath}: ${error}`,
    );
    await upsertProvenance({
      logger,
      db,
      providerId,
      entity,
      file,
      contentHash,
      secretRefs: secretRefs ?? [],
      status: "error",
      errorMessage: String(error),
      warnings: (deprecations ?? []).map((d) => formatDeprecationWarning(d)),
    });
    result.errors++;
    failed.push({
      repository: file.repository,
      filePath: file.filePath,
      message: `${kindNameOf(entity)} "${entity.metadata.name}": ${extractErrorMessage(error)}`,
    });
  };

  // 3. Sort by dependency order (topological sort via entity refs). Objects in
  // a cycle fail; everything else is still applied.
  let sorted: CollectedEntity[];
  try {
    sorted = sortEntitiesByDependency({ entities });
  } catch (error) {
    if (!(error instanceof DependencyCycleError)) throw error;
    sorted = error.sorted;
    for (const entry of error.blocked) await recordFailure({ entry, error });
  }

  // 4. Reconcile in dependency order (provenance written immediately per entity)
  const references = createReferenceIndex({ db });
  for (const entry of sorted) {
    const { entity, contentHash, file, secretRefs, deprecations } = entry;
    try {
      await reconcileEntity({
        entity,
        deprecations: deprecations ?? [],
        contentHash,
        secretRefs: secretRefs ?? [],
        file,
        providerId,
        db,
        logger,
        kindRegistry,
        secretStore,
        result,
        references,
        withClaim,
      });
    } catch (error) {
      await recordFailure({ entry, error });
    }
  }

  // 5. Detect orphans. A file that was not read or not understood may declare
  // any object, also one that came from another file before, so nothing counts
  // as removed until every file is readable again.
  await (unread.length === 0 && broken.length === 0
    ? detectOrphans({
        db,
        providerId,
        seenEntityKeys,
        deletionPolicy,
        kindRegistry,
        logger,
        result,
        failed,
      })
    : markObjectsOfBrokenFiles({
        db,
        providerId,
        appliedEntityKeys: new Set(
          entities.map(({ entity }) =>
            entityKeyOf({
              namespace: namespaceOf(entity.apiVersion),
              kind: entity.kind,
              name: entity.metadata.name,
            }),
          ),
        ),
        broken,
      }));

  // 6. Update provider sync status
  await updateProviderSyncStatus({
    db,
    providerId,
    error: describeSyncProblems({ unread, broken, conflicts, failed }),
  });

  if (unread.length > 0) {
    result.unreadError = describeSyncProblems({ unread, broken: [], conflicts: [] });
  }
  return result;
}

// ─── Entity Reconciliation ─────────────────────────────────────────────────

async function reconcileEntity(params: {
  entity: EntityEnvelope;
  deprecations: DeprecatedSpelling[];
  contentHash: string;
  secretRefs: string[];
  file: DiscoveredFile;
  providerId: string;
  db: Db;
  logger: Logger;
  kindRegistry: InternalEntityKindRegistry;
  secretStore: SecretStore;
  result: ReconcileResult;
  references: ReferenceIndex;
  withClaim?: SyncLocks["withClaim"];
}): Promise<void> {
  const {
    entity,
    deprecations,
    contentHash,
    secretRefs,
    file,
    providerId,
    db,
    logger,
    kindRegistry,
    secretStore,
    result,
    references,
    withClaim,
  } = params;
  const identity = identityOf(entity);
  const deprecationWarnings = deprecations.map((d) => formatDeprecationWarning(d));

  // What every reference pointed at, stored with the entity (see `resolvedRefs`).
  const resolvedRefs: ResolvedRefs = {};

  // Build resolve function that queries local provenance (no RPC round-trip)
  const resolveEntityRef = async (refParams: {
    apiVersion: string;
    kind: string;
    entityName: string;
  }): Promise<string | undefined> => {
    const namespace = namespaceOf(refParams.apiVersion);
    const rows = await db
      .select({ entityId: schema.provenance.entityId })
      .from(schema.provenance)
      .where(
        and(
          whereProvenanceIdentity({
            namespace,
            kind: refParams.kind,
            entityName: refParams.entityName,
          }),
          eq(schema.provenance.status, "synced"),
          // Only the OWNER row holds a real object id (a conflicting
          // provider's row is a `pending-` placeholder, a claim has no
          // object yet), so this is unique.
          notLike(schema.provenance.entityId, "pending-%"),
          notLike(schema.provenance.entityId, `${CLAIM_ENTITY_ID_PREFIX}%`),
        ),
      );
    const entityId = rows[0]?.entityId;
    resolvedRefs[
      entityKeyOf({ namespace, kind: refParams.kind, name: refParams.entityName })
    ] = entityId ?? null;
    return entityId;
  };

  // Accumulates warnings from all resolveSecretsBySchema calls during this reconciliation
  const reconcileWarnings: string[] = [];

  const context = {
    logger,
    resolveEntityRef,
    resolveSecretsBySchema: async <T>(params: {
      value: T;
      schema: z.ZodTypeAny;
    }): Promise<{ resolved: T; warnings: string[] }> => {
      const result = await resolveSecretsBySchema({
        value: params.value as unknown,
        schema: params.schema,
        secretStore,
      });
      reconcileWarnings.push(...result.warnings);
      return { resolved: result.resolved as T, warnings: result.warnings };
    },
    addWarning: (message: string) => {
      reconcileWarnings.push(message);
    },
  };

  // Look up registered kind
  const kindDef = kindRegistry.getKind({
    apiVersion: entity.apiVersion,
    kind: entity.kind,
  });

  if (!kindDef) {
    throw new Error(
      `Unknown entity kind: ${entity.kind} (${entity.apiVersion})`,
    );
  }

  // Check THIS provider's provenance for diff (provenance is provider-scoped).
  const existing = await findOwnProvenance({ db, providerId, ...identity });
  // The object this repository created under the name, no longer tracked.
  const detached =
    existing && hasObjectId(existing.entityId)
      ? undefined
      : await findDetachedObject({ db, ...identity, repository: file.repository });

  // The old spelling keeps working only for an object that had it before the
  // upgrade. Reported with every other problem of the spec, all at once.
  const rejectedSpellings = allowsDeprecatedSpelling({
    row: existing && {
      deprecatedSpellingAllowed: existing.deprecatedSpellingAllowed,
      tracksObject: hasObjectId(existing.entityId),
    },
    detached,
  })
    ? []
    : deprecations;

  // Validate spec against merged schema
  const mergedSchema = kindRegistry.getMergedSpecSchema({
    apiVersion: entity.apiVersion,
    kind: entity.kind,
  });

  const validationResult = mergedSchema.safeParse(entity.spec);
  if (rejectedSpellings.length > 0) {
    const problems = [
      ...rejectedSpellings.map(({ path, fix }) => `${path}: ${fix}`),
      ...(validationResult.success
        ? []
        : validationResult.error.issues.map(
            (issue) => `spec.${issue.path.join(".")}: ${issue.message}`,
          )),
    ];
    throw new Error(
      `The deprecated spelling is not accepted for new files. ${problems.join("; ")}`,
    );
  }
  if (!validationResult.success) {
    throw new Error(
      `Spec validation failed: ${validationResult.error.message}`,
    );
  }

  // Sections and fields no installed plugin knows are not applied. Say so on
  // the object: it is applied once the plugin that provides it is installed.
  // Added after the fast path's inputs, so a later apply replaces the warnings.
  for (const unknown of findUnknownFields({
    schema: toJsonSchema(mergedSchema as z.ZodTypeAny),
    value: entity.spec,
    basePath: "spec",
  })) {
    reconcileWarnings.push(
      `"${unknown.path}" is not applied: ${entity.kind} has no such field and no installed plugin provides it.`,
    );
  }

  // Reject secret templates in metadata (display fields must never contain secrets)
  const metadataSecrets = collectSecretNames({ value: entity.metadata });
  if (metadataSecrets.length > 0) {
    throw new Error(
      `Secret templates are not allowed in metadata fields (found: ${metadataSecrets.join(", ")}). ` +
        `Secrets can only be referenced in the spec section.`,
    );
  }

  // Validate all referenced secrets exist before reconciliation.
  // This catches typos / missing secrets early even though resolution is deferred
  // to when the plugin explicitly calls context.resolveSecretsBySchema().
  for (const name of secretRefs) {
    await secretStore.resolve(name);
  }

  const appliedSections = kindRegistry
    .getExtensions({ apiVersion: entity.apiVersion, kind: entity.kind })
    .map((extension) => extension.namespace)
    .filter((namespace) => entity.spec?.[namespace] !== undefined)
    .toSorted();

  if (
    existing &&
    existing.status === "synced" &&
    existing.lastSyncHash === contentHash &&
    (existing.appliedSections ?? []).join(",") === appliedSections.join(",") &&
    (await references.areCurrent({
      stored: existing.resolvedRefs,
      spec: entity.spec,
    }))
  ) {
    // Unchanged and synced: skip reconciliation. Only where it comes from may
    // have changed (the file was moved), and later syncs rely on that. A file
    // still written the old way says so on the object, without being applied
    // again and without a history entry.
    const stored = existing.warnings ?? [];
    const warnings = [
      ...stored.filter((warning) => !isDeprecationWarning(warning)),
      ...deprecationWarnings,
    ];
    const moved =
      existing.repository !== file.repository || existing.filePath !== file.filePath;
    const migrated = existing.deprecatedSpellingAllowed && deprecations.length === 0;
    if (moved || migrated || warnings.join("\n") !== stored.join("\n")) {
      await db
        .update(schema.provenance)
        .set({
          repository: file.repository,
          filePath: file.filePath,
          warnings,
          ...(migrated ? { deprecatedSpellingAllowed: false } : {}),
        })
        .where(eq(schema.provenance.id, existing.id));
    }
    result.unchanged++;
    return;
  }

  // This provider owns the name once its row is a claim or names an object.
  const ownsName =
    existing !== undefined && !isPendingEntityId(existing.entityId);
  const ownedEntityId =
    existing && hasObjectId(existing.entityId) ? existing.entityId : undefined;

  if (!ownsName) {
    // Fail fast with the owner's details (re-checked under the claim lock).
    await assertNotOwnedByAnotherProvider({ db, providerId, ...identity });
  }

  // An object this repository created and GitOps stopped tracking (its provider
  // was deleted, or someone kept it in Checkstack) is taken up again. A kind
  // creates a new object when that one no longer exists.
  const existingEntityId = ownedEntityId ?? detached?.entityId;

  // Semantic checks the kind (and its extensions) declare. The manifest
  // validator runs the very same function, so the two cannot disagree.
  const semanticIssues = await runKindValidation({
    kindRegistry,
    entity,
    existingEntityId,
  });
  if (semanticIssues.length > 0) {
    throw new Error(
      `Spec validation failed: ${semanticIssues
        .map((i) => (i.path ? `${i.path}: ${i.message}` : i.message))
        .join("; ")}`,
    );
  }

  if (!ownsName) {
    // Claim the name BEFORE creating anything. Only the claim (a provenance
    // row that counts as the owner) runs under the short cross-provider claim
    // lock, never the reconcile: a lock held across a long reconcile would be
    // aborted by the lock pool's idle-in-transaction timeout. Once claimed,
    // no other provider can create the name, and a failed reconcile leaves
    // the claim for the next sync to retry, never an object it cannot track.
    const claim = () =>
      claimName({
        db,
        providerId,
        entity,
        file,
        secretRefs,
        deprecatedSpellingAllowed: detached?.deprecatedSpellingAllowed ?? false,
      });
    await (withClaim ? withClaim({ ...identity, fn: claim }) : claim());
  }

  // Call base kind reconciler with raw spec (secrets NOT pre-resolved).
  // Plugins use context.resolveSecretsBySchema() to resolve specific fields.
  const reconcileResult = await kindDef.reconcile({
    // `spec` is always present for the kind (the registry checks it against
    // the kind's schema before the typed reconcile runs).
    entity: { ...entity, spec: entity.spec },
    existingEntityId,
    context,
  });
  const created =
    ownedEntityId === undefined && reconcileResult.entityId !== existingEntityId;
  if (reconcileResult.entityId !== ownedEntityId) {
    // Track the object BEFORE the extensions run: when one fails, the next sync
    // must continue with this object instead of creating another one.
    await trackObject({
      db,
      providerId,
      entity,
      repository: file.repository,
      entityId: reconcileResult.entityId,
    });
  }

  // Call extension reconcilers for present namespaces
  const extensions = kindRegistry.getExtensions({
    apiVersion: entity.apiVersion,
    kind: entity.kind,
  });

  for (const ext of extensions) {
    const extensionSpec = entity.spec?.[ext.namespace];
    if (extensionSpec !== undefined) {
      await ext.reconcile({
        entity,
        extensionSpec,
        entityId: reconcileResult.entityId,
        context,
      });
    }
  }

  // Update provenance
  await upsertProvenance({
    logger,
    db,
    providerId,
    entity,
    file,
    contentHash,
    secretRefs,
    entityId: reconcileResult.entityId,
    status: "synced",
    appliedSections,
    warnings: [...deprecationWarnings, ...reconcileWarnings],
    // Moved to the current form: from now on the old one is rejected.
    ...(deprecations.length === 0 ? { deprecatedSpellingAllowed: false } : {}),
    resolvedRefs,
    created,
  });
  references.record({ ...identity, entityId: reconcileResult.entityId });

  if (created) {
    result.created++;
  } else {
    result.updated++;
  }
}

/**
 * Claim an identity for this provider: re-check that no other provider owns
 * it, then turn this provider's row (inserted, or its `pending-` placeholder)
 * into a claim. Runs under the claim lock; the one-owner index is the
 * backstop, so a racing second claim fails instead of creating a duplicate.
 */
async function claimName({
  db,
  providerId,
  entity,
  file,
  secretRefs,
  deprecatedSpellingAllowed,
}: {
  db: Db;
  providerId: string;
  entity: EntityEnvelope;
  file: DiscoveredFile;
  secretRefs: string[];
  /** Carried over from a detached object the claim takes up again. */
  deprecatedSpellingAllowed: boolean;
}): Promise<void> {
  const identity = identityOf(entity);
  await assertNotOwnedByAnotherProvider({ db, providerId, ...identity });
  const claimId = `${CLAIM_ENTITY_ID_PREFIX}${uuidv4()}`;
  const claimMessage =
    "Claimed by this provider: the object is created by this sync.";
  try {
    await db
      .insert(schema.provenance)
      .values({
        id: uuidv4(),
        apiVersion: normalizeApiVersion(entity.apiVersion),
        ...identity,
        deprecatedSpellingAllowed,
        entityId: claimId,
        providerId,
        repository: file.repository,
        filePath: file.filePath,
        // Never the content hash: the fast path must not skip a claim.
        lastSyncHash: "",
        secretRefs,
        status: "error",
        errorMessage: claimMessage,
      })
      .onConflictDoUpdate({
        target: [
          schema.provenance.providerId,
          schema.provenance.namespace,
          schema.provenance.kind,
          schema.provenance.entityName,
        ],
        set: {
          entityId: claimId,
          lastSyncHash: "",
          errorMessage: claimMessage,
          ...(deprecatedSpellingAllowed ? { deprecatedSpellingAllowed } : {}),
          apiVersion: normalizeApiVersion(entity.apiVersion),
        },
      });
  } catch (error) {
    // Another provider claimed it in between (the one-owner index): report
    // that owner, never a raw constraint error.
    await assertNotOwnedByAnotherProvider({ db, providerId, ...identity });
    throw error;
  }
}

/**
 * Store the id of an object the base kind just created (or took up again) in
 * this provider's row. The row stays an error until the whole file is applied,
 * so a failure or a crash from here on is retried with the same object.
 */
async function trackObject({
  db,
  providerId,
  entity,
  repository,
  entityId,
}: {
  db: Db;
  providerId: string;
  entity: EntityEnvelope;
  repository: string;
  entityId: string;
}): Promise<void> {
  await db
    .update(schema.provenance)
    .set({
      entityId,
      status: "error",
      errorMessage: "Created, but not completely applied yet. The next sync continues.",
    })
    .where(
      and(
        eq(schema.provenance.providerId, providerId),
        whereProvenanceIdentity(identityOf(entity)),
      ),
    );
  await adoptDetachedObject({ db, ...identityOf(entity), repository });
}

/** Every provenance row of one provider. */
const loadProviderProvenance = ({ db, providerId }: { db: Db; providerId: string }) =>
  db
    .select()
    .from(schema.provenance)
    .where(eq(schema.provenance.providerId, providerId));

/** This provider's provenance row for one identity, if any. */
async function findOwnProvenance({
  db,
  providerId,
  namespace,
  kind,
  entityName,
}: {
  db: Db;
  providerId: string;
  namespace: string;
  kind: string;
  entityName: string;
}): Promise<typeof schema.provenance.$inferSelect | undefined> {
  const rows = await db
    .select()
    .from(schema.provenance)
    .where(
      and(
        eq(schema.provenance.providerId, providerId),
        whereProvenanceIdentity({ namespace, kind, entityName }),
      ),
    );
  return rows[0];
}

/**
 * An identity another provider already OWNS (its row holds a real object
 * id) is a conflict: one provider may never take over, overwrite or later
 * delete another provider's object.
 */
export class ProvenanceOwnershipConflictError extends Error {
  constructor(args: {
    kind: string;
    entityName: string;
    ownerProviderId: string;
    ownerRepository: string;
    ownerFilePath: string;
  }) {
    super(
      `${args.kind} "${args.entityName}" is already managed by another GitOps provider (${args.ownerProviderId}, ${args.ownerRepository}/${args.ownerFilePath}). A provider cannot take over another provider's objects: declare it in one repository only, or rename it.`,
    );
    this.name = "ProvenanceOwnershipConflictError";
  }
}

async function assertNotOwnedByAnotherProvider({
  db,
  providerId,
  namespace,
  kind,
  entityName,
}: {
  db: Db;
  providerId: string;
  namespace: string;
  kind: string;
  entityName: string;
}): Promise<void> {
  const [owner] = await db
    .select()
    .from(schema.provenance)
    .where(
      and(
        whereProvenanceIdentity({ namespace, kind, entityName }),
        ne(schema.provenance.providerId, providerId),
        notLike(schema.provenance.entityId, "pending-%"),
      ),
    );
  if (owner) {
    throw new ProvenanceOwnershipConflictError({
      kind: qualifiedKindName({ namespace, kind }),
      entityName,
      ownerProviderId: owner.providerId,
      ownerRepository: owner.repository,
      ownerFilePath: owner.filePath,
    });
  }
}

/** Why an object of a kind that is not registered cannot be deleted. */
export const missingKindMessage = ({ kind }: { kind: string }): string =>
  `It was not deleted: no installed plugin provides the kind ${kind}. Install that plugin again to delete it.`;

// ─── Orphan Detection ──────────────────────────────────────────────────────

async function detectOrphans(params: {
  db: Db;
  providerId: string;
  seenEntityKeys: Set<string>;
  deletionPolicy: "orphan" | "auto";
  kindRegistry: InternalEntityKindRegistry;
  logger: Logger;
  result: ReconcileResult;
  failed: SyncIssue[];
}): Promise<void> {
  const { db, providerId, seenEntityKeys, deletionPolicy, logger, result, failed } =
    params;

  const allProvenance = await loadProviderProvenance({ db, providerId });

  for (const prov of allProvenance) {
    const key = entityKeyOf({
      namespace: prov.namespace,
      kind: prov.kind,
      name: prov.entityName,
    });
    const kindName = qualifiedKindName(prov);
    if (!seenEntityKeys.has(key)) {
      if (deletionPolicy === "auto") {
        // Call the kind's delete reconciler before removing provenance
        const kindDef = params.kindRegistry.getKind({
          apiVersion: prov.apiVersion,
          kind: prov.kind,
        });

        // An object of a kind nobody provides right now cannot be deleted, so
        // its record stays and the deletion is tried again by the next sync.
        if (!kindDef && hasObjectId(prov.entityId)) {
          const message = missingKindMessage({ kind: kindName });
          await db
            .update(schema.provenance)
            .set({ status: "orphaned", errorMessage: message })
            .where(eq(schema.provenance.id, prov.id));
          result.errors++;
          failed.push({
            repository: prov.repository,
            filePath: prov.filePath,
            message: `${kindName} "${prov.entityName}": ${message}`,
          });
          continue;
        }

        // Do not call delete reconciler if it's a pending error record
        if (kindDef?.delete && hasObjectId(prov.entityId)) {
          try {
            await kindDef.delete({
              entityName: prov.entityName,
              entityId: prov.entityId,
              context: {
                logger,
                resolveEntityRef: async () => {
                  // eslint-disable-next-line unicorn/no-useless-undefined
                  return undefined;
                },
                resolveSecretsBySchema: async <T>(params: { value: T; schema: z.ZodTypeAny }): Promise<{ resolved: T; warnings: string[] }> =>
                  ({ resolved: params.value, warnings: [] }),
              },
            });
          } catch (deleteError) {
            logger.error(
              `Reconciler: delete reconciler failed for ${key}: ${deleteError}`,
            );
            result.errors++;
            failed.push({
              repository: prov.repository,
              filePath: prov.filePath,
              message: `${kindName} "${prov.entityName}": could not be deleted: ${extractErrorMessage(deleteError)}`,
            });
            continue;
          }
        }

        await recordDeletion({ db, provenance: prov, logger });
        await db
          .delete(schema.provenance)
          .where(eq(schema.provenance.id, prov.id));
        result.deleted++;
        logger.debug(
          `Reconciler: auto-deleted orphaned entity ${key} (provider: ${providerId})`,
        );
      } else {
        // Mark as orphaned
        await db
          .update(schema.provenance)
          .set({ status: "orphaned" })
          .where(eq(schema.provenance.id, prov.id));
        result.orphaned++;
        logger.debug(
          `Reconciler: marked entity ${key} as orphaned (provider: ${providerId})`,
        );
      }
    }
  }
}

/**
 * Show on every object of a file that cannot be parsed why it is no longer
 * updated. Its file is still in the repository, so it is not an orphan.
 */
async function markObjectsOfBrokenFiles({
  db,
  providerId,
  appliedEntityKeys,
  broken,
}: {
  db: Db;
  providerId: string;
  appliedEntityKeys: Set<string>;
  broken: readonly SyncIssue[];
}): Promise<void> {
  if (broken.length === 0) return;
  for (const row of await loadProviderProvenance({ db, providerId })) {
    const key = entityKeyOf({
      namespace: row.namespace,
      kind: row.kind,
      name: row.entityName,
    });
    if (appliedEntityKeys.has(key)) continue;
    const issue = brokenFileOf({ row, broken });
    if (!issue) continue;
    await db
      .update(schema.provenance)
      .set({
        status: "error",
        errorMessage: `The file could not be understood: ${issue.message}`,
      })
      .where(eq(schema.provenance.id, row.id));
  }
}

// ─── Helpers ───────────────────────────────────────────────────────────────

async function upsertProvenance(params: {
  db: Db;
  providerId: string;
  entity: EntityEnvelope;
  file: DiscoveredFile;
  contentHash: string;
  secretRefs: string[];
  /** Required for synced status. On error, may be omitted to preserve existing value. */
  entityId?: string;
  /** Extension sections applied (synced only). */
  appliedSections?: string[];
  status: "synced" | "error";
  errorMessage?: string;
  /** Warnings about unresolved secret templates in non-secret fields. */
  warnings?: string[];
  /** What the entity's references pointed at (synced only). */
  resolvedRefs?: ResolvedRefs;
  /** This sync created the object. */
  created?: boolean;
  /** Set to false once the object syncs in the current form. */
  deprecatedSpellingAllowed?: false;
  logger?: Pick<Logger, "warn">;
}): Promise<void> {
  const {
    logger,
    db,
    providerId,
    entity,
    file,
    contentHash,
    secretRefs,
    entityId,
    appliedSections,
    status,
    errorMessage,
    warnings,
    resolvedRefs,
    created = false,
    deprecatedSpellingAllowed,
  } = params;
  const identity = identityOf(entity);
  // The sync-history event decided inside the upsert, appended after it.
  let pendingEvent: NewProvenanceEvent | undefined;
  // Pure-db select + upsert (no plugin/secret RPC between them): one scoped
  // transaction pays a single SET LOCAL search_path for the pair.
  await withScopedTransaction({
    db,
    run: async (tx) => {
      const existing = await tx
        .select()
        .from(schema.provenance)
        .where(
          and(
            eq(schema.provenance.providerId, providerId),
            whereProvenanceIdentity(identity),
          ),
        );

      const previous = existing[0];
      const recordEvent = async (args: {
        provenanceId: string;
        resolvedEntityId: string;
      }) => {
        // The row already names the object it was just created for (it is stored
        // before the extensions run), so the row alone no longer tells.
        const outcome = created ? "created" : decideProvenanceEvent({
          previous: previous
            ? {
                hash: previous.lastSyncHash,
                status: previous.status,
                errorMessage: previous.errorMessage,
                entityId: previous.entityId,
              }
            : undefined,
          next:
            status === "synced"
              ? {
                  status,
                  hash: contentHash,
                  entityId: args.resolvedEntityId,
                }
              : {
                  status,
                  hash: contentHash,
                  errorMessage: errorMessage ?? "",
                  entityId: args.resolvedEntityId,
                },
        });
        if (!outcome) return;
        pendingEvent = {
          provenanceId: args.provenanceId,
          namespace: identity.namespace,
          kind: entity.kind,
          entityId: args.resolvedEntityId,
          entityName: entity.metadata.name,
          providerId,
          repository: file.repository,
          filePath: file.filePath,
          hash: contentHash,
          previousHash: previousHashOf(
            previous
              ? {
                  hash: previous.lastSyncHash,
                  status: previous.status,
                  errorMessage: previous.errorMessage,
                  entityId: previous.entityId,
                }
              : undefined,
          ),
          outcome,
          errorMessage: outcome === "failed" ? (errorMessage ?? null) : null,
        };
      };

      if (previous) {
        await recordEvent({
          provenanceId: previous.id,
          resolvedEntityId: entityId ?? previous.entityId,
        });
        await tx
          .update(schema.provenance)
          .set({
            lastSyncHash: contentHash,
            secretRefs,
            apiVersion: normalizeApiVersion(entity.apiVersion),
            entityTitle: entity.metadata.title ?? null,
            // Preserve existing entityId on error retries; update on successful reconcile
            ...(entityId ? { entityId } : {}),
            ...(resolvedRefs ? { resolvedRefs } : {}),
            ...(appliedSections ? { appliedSections } : {}),
            status,
            errorMessage: errorMessage ?? null,
            warnings: warnings ?? [],
            ...(deprecatedSpellingAllowed === undefined ? {} : { deprecatedSpellingAllowed }),
            repository: file.repository,
            filePath: file.filePath,
            lastSyncedAt: new Date(),
          })
          .where(eq(schema.provenance.id, previous.id));
        return;
      }

      // First-time error: no entityId available yet because the entity failed to create.
      // We MUST create a provenance record anyway so the error shows in the UI.
      // We use a "pending-" prefix so the orphan detector knows not to call the delete reconciler.
      const resolvedEntityId = entityId ?? `pending-${uuidv4()}`;

      const provenanceId = uuidv4();
      await tx.insert(schema.provenance).values({
        id: provenanceId,
        apiVersion: normalizeApiVersion(entity.apiVersion),
        ...identity,
        entityTitle: entity.metadata.title ?? null,
        entityId: resolvedEntityId,
        providerId,
        repository: file.repository,
        filePath: file.filePath,
        lastSyncHash: contentHash,
        secretRefs,
        appliedSections,
        status,
        errorMessage: errorMessage ?? null,
        warnings: warnings ?? [],
      });
      await recordEvent({ provenanceId, resolvedEntityId });
    },
  });
  if (pendingEvent) {
    await appendEventBestEffort({ db, event: pendingEvent, logger });
  }
}

/**
 * Append a sync-history event OUTSIDE the provenance transaction and never let
 * it fail the sync: the history is informational, the provenance row is the
 * source of truth.
 */
async function appendEventBestEffort({
  db,
  event,
  logger,
}: {
  db: Db;
  event: NewProvenanceEvent;
  logger?: Pick<Logger, "warn">;
}): Promise<void> {
  try {
    await appendProvenanceEvent({ db, event });
  } catch (error) {
    logger?.warn(
      `Reconciler: failed to record sync history for ${entityKeyOf({ namespace: event.namespace, kind: event.kind, name: event.entityName })}: ${error}`,
    );
  }
}

/** Record on the provider how its last sync went. */
export async function updateProviderSyncStatus(params: {
  db: Db;
  providerId: string;
  error?: string;
}): Promise<void> {
  const { db, providerId, error } = params;

  await db
    .update(schema.providers)
    .set({
      lastSyncAt: new Date(),
      lastSyncError: error?.slice(0, MAX_SYNC_ERROR_LENGTH) ?? null,
      updatedAt: new Date(),
    })
    .where(eq(schema.providers.id, providerId));
}

/**
 * Record that a managed entity was deleted because its source disappeared
 * (auto policy, or a confirmed orphan deletion). Placeholder (`pending-`)
 * entities never existed, so they get no event.
 */
export async function recordDeletion({
  db,
  provenance,
  logger,
}: {
  db: Db;
  provenance: typeof schema.provenance.$inferSelect;
  logger?: Pick<Logger, "warn">;
}): Promise<void> {
  if (!hasObjectId(provenance.entityId)) return;
  await appendEventBestEffort({
    db,
    logger,
    event: {
      provenanceId: provenance.id,
      namespace: provenance.namespace,
      kind: provenance.kind,
      entityId: provenance.entityId,
      entityName: provenance.entityName,
      providerId: provenance.providerId,
      repository: provenance.repository,
      filePath: provenance.filePath,
      hash: "",
      previousHash: provenance.lastSyncHash === "" ? null : provenance.lastSyncHash,
      outcome: "deleted",
      errorMessage: null,
    },
  });
}
