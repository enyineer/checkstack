import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  sql,
  type SQL,
} from "drizzle-orm";
import { readScopeSql, type SafeDatabase } from "@checkstack/backend-api";
import type { ReadScope } from "@checkstack/common";
import type { ArtifactStateFilter } from "@checkstack/automation-common";
import { automationArtifacts, automations } from "./schema";
import type { RunSecretRegistry } from "./dispatch/run-secret-registry";
import {
  decodeArtifactCursor,
  encodeArtifactCursor,
} from "./artifact-cursor";

/**
 * Inputs for recording a new artifact.
 */
export interface RecordArtifactInput {
  automationId: string;
  runId: string;
  stepId: string;
  /** Operator-assigned action id, if any. */
  actionId: string | null;
  /** Fully qualified artifact type (e.g. "jira.issue"). */
  artifactType: string;
  /** Artifact data; the engine validated it against the type's schema. */
  data: Record<string, unknown>;
  /** The artifact type's schema version the data was written at (default 1). */
  schemaVersion?: number;
  /** Durable lookup key (typically incidentId). */
  contextKey: string | null;
  /** What the artifact is about (see `resolveArtifactKey`). */
  key: string | null;
  /** `<kind>:<id>` when the type declares a lifecycle (see `lifecycleEntityOf`). */
  lifecycleEntity: string | null;
}

export interface PersistedArtifact {
  id: string;
  automationId: string;
  runId: string;
  stepId: string;
  actionId: string | null;
  artifactType: string;
  data: Record<string, unknown>;
  /** The schema version `data` was written at (1 for rows predating versioning). */
  schemaVersion: number;
  contextKey: string | null;
  key: string | null;
  lifecycleEntity: string | null;
  closedAt: Date | null;
  createdAt: Date;
}

/** Which automations a cross-run artifact search reads. */
export type ArtifactSource =
  /** One automation (this one, or a named one the run-as account may read). */
  | { kind: "automation"; automationId: string }
  /** Every automation inside a read scope (`any_automation`). */
  | { kind: "scope"; scope: ReadScope };

export interface FindLatestArtifactInput {
  artifactType: string;
  source: ArtifactSource;
  /** Match any of these keys; `undefined` = any key (including none). */
  keys?: ReadonlyArray<string>;
  state: ArtifactStateFilter;
}

export interface ListArtifactsQuery {
  /** The caller's read scope on automations (`listFilter`). */
  scope: ReadScope;
  automationId?: string;
  key?: string;
  type?: string;
  state: ArtifactStateFilter;
  limit: number;
  cursor?: string;
}

export interface ListedArtifactRow extends PersistedArtifact {
  automationName: string;
}

/**
 * Persistence interface for artifacts. The dispatch engine writes a row on
 * every successful action that declares `produces` (after validating it
 * against the type's schema); consumers read through the lookups below.
 *
 * "Open" means `closed_at IS NULL`. An artifact closes when its type's
 * lifecycle says the entity it tracks is done ({@link closeByLifecycleEntity},
 * driven by entity changes) or when a `close_artifact` step closes it
 * ({@link close}). Every lookup below reads shared Postgres rows, so every pod
 * answers the same.
 */
export interface ArtifactStore {
  record(input: RecordArtifactInput): Promise<PersistedArtifact>;
  /**
   * Resolve several artifact types at once (a consuming action's `consumes`
   * list): per requested type, the most recent not-closed match, keyed by
   * `artifactType`, in a SINGLE `inArray` query. Types with no match are
   * absent from the map.
   *
   * Exactly one correlation applies:
   * - `contextKey` set: artifacts of that context key from ANY run of the
   *   automation (the lifecycle case: the run for an issue's close reads the
   *   incident the run for its creation opened);
   * - otherwise `runId`: only artifacts of THAT run. A run without a context
   *   key has no entity to correlate on, so an earlier run's artifact (another
   *   system's incident) must never be handed to it.
   */
  findLatestByTypes(
    input: {
      automationId: string;
      artifactTypes: ReadonlyArray<string>;
    } & ({ contextKey: string } | { runId: string }),
  ): Promise<Map<string, PersistedArtifact>>;
  /**
   * The most recent not-closed artifact EACH action (by `actionId`) produced
   * for one context key across every run of the automation - one row per
   * action id. Seeds `artifacts.<actionId>` at run start so a later run for
   * the same entity (e.g. the same Jira issue) can reference what an earlier
   * run produced (e.g. the incident it opened). Rows without an action id are
   * never referenceable and are skipped.
   */
  findLatestPerAction(input: {
    automationId: string;
    contextKey: string;
  }): Promise<PersistedArtifact[]>;
  /**
   * `find_artifact`: the newest artifact of one type from the given source,
   * optionally narrowed to a set of keys and an open/closed state. One
   * indexed query; the source's read scope is part of it.
   */
  findLatest(input: FindLatestArtifactInput): Promise<PersistedArtifact | undefined>;
  /** One artifact by id (`close_artifact` re-reads the row it closes). */
  getById(artifactId: string): Promise<PersistedArtifact | undefined>;
  /**
   * Close one artifact of one automation. Returns true when it was open and
   * is now closed, false when it was already closed or does not belong to
   * that automation (a step only closes its own automation's artifacts).
   */
  close(input: { artifactId: string; automationId: string }): Promise<boolean>;
  /**
   * Close every OPEN artifact tracking one of these lifecycle entities
   * (`<kind>:<id>` markers), restricted to the given artifact types. One
   * set-based update served by the partial lifecycle index. Returns the
   * number of artifacts closed.
   */
  closeByLifecycleEntity(input: {
    markers: ReadonlyArray<string>;
    artifactTypes: ReadonlyArray<string>;
  }): Promise<number>;
  /**
   * Fill `lifecycle_entity` for the open artifacts of one lifecycle type that
   * predate the column (or the type's lifecycle): `<kind>:` + the data field
   * holding the entity id. Idempotent. Returns the backfilled rows.
   */
  backfillLifecycleEntity(input: {
    artifactType: string;
    entityKind: string;
    idField: string;
  }): Promise<Array<{ id: string; entityId: string }>>;
  /**
   * The distinct entity ids the OPEN artifacts of one lifecycle type track
   * (the boot reconcile re-checks them all, so a change missed while a pod
   * was down, or a reconcile interrupted mid-way, is caught next boot).
   */
  openLifecycleEntityIds(input: {
    artifactType: string;
    entityKind: string;
  }): Promise<string[]>;
  /** `listArtifacts`: newest first, keyset-paged, inside the caller's read scope. */
  list(input: ListArtifactsQuery): Promise<{
    items: ListedArtifactRow[];
    nextCursor: string | null;
  }>;
}

type ArtifactDb = SafeDatabase<{
  automationArtifacts: typeof automationArtifacts;
  automations: typeof automations;
}>;

function stateFilter(state: ArtifactStateFilter): SQL | undefined {
  if (state === "open") return isNull(automationArtifacts.closedAt);
  if (state === "closed") return isNotNull(automationArtifacts.closedAt);
  return undefined;
}

function mapRow(
  row: typeof automationArtifacts.$inferSelect,
): PersistedArtifact {
  return {
    id: row.id,
    automationId: row.automationId,
    runId: row.runId,
    stepId: row.stepId,
    actionId: row.actionId,
    artifactType: row.artifactType,
    data: row.data,
    schemaVersion: row.schemaVersion,
    contextKey: row.contextKey,
    key: row.key,
    lifecycleEntity: row.lifecycleEntity,
    closedAt: row.closedAt,
    createdAt: row.createdAt,
  };
}

export function createArtifactStore(
  db: ArtifactDb,
  /**
   * Run-scoped secret values accumulated during dispatch. When provided,
   * an artifact's `data` is masked (Jenkins-style, by-value) BEFORE
   * insert — so a resolved connection credential surfaced into a produced
   * artifact can't reach a replay / run-detail reader unmasked. Same
   * persist-time choke-point pattern as the run-state + run stores.
   * Optional so tests / older boots degrade to no masking.
   */
  secretRegistry?: RunSecretRegistry,
): ArtifactStore {

  return {
    async record(input) {
      // Mask resolved secret values out of the artifact data BEFORE insert
      // — the persistence choke point, so a credential surfaced into a
      // produced artifact never reaches a replay / run-detail reader.
      const maskedData = (secretRegistry?.maskDeep(input.runId, input.data) ??
        input.data) as Record<string, unknown>;
      const [row] = await db
        .insert(automationArtifacts)
        .values({
          automationId: input.automationId,
          runId: input.runId,
          stepId: input.stepId,
          actionId: input.actionId,
          artifactType: input.artifactType,
          data: maskedData,
          schemaVersion: input.schemaVersion ?? 1,
          contextKey: input.contextKey,
          key: input.key,
          lifecycleEntity: input.lifecycleEntity,
        })
        .returning();
      if (!row) {
        throw new Error(
          "Failed to record artifact — insert returned no rows",
        );
      }
      return mapRow(row);
    },

    async findLatestByTypes(input) {
      if (input.artifactTypes.length === 0) return new Map();
      const filters = [
        eq(automationArtifacts.automationId, input.automationId),
        inArray(automationArtifacts.artifactType, [...input.artifactTypes]),
        "contextKey" in input
          ? eq(automationArtifacts.contextKey, input.contextKey)
          : eq(automationArtifacts.runId, input.runId),
        isNull(automationArtifacts.closedAt),
      ];

      // Ordered newest-first so the FIRST row seen per type is the most recent
      // (per-type "most recent match wins").
      const rows = await db
        .select()
        .from(automationArtifacts)
        .where(and(...filters))
        .orderBy(desc(automationArtifacts.createdAt));

      const byType = new Map<string, PersistedArtifact>();
      for (const row of rows) {
        if (!byType.has(row.artifactType)) {
          byType.set(row.artifactType, mapRow(row));
        }
      }
      return byType;
    },

    async findLatestPerAction(input) {
      const filters = [
        eq(automationArtifacts.automationId, input.automationId),
        eq(automationArtifacts.contextKey, input.contextKey),
        isNotNull(automationArtifacts.actionId),
        isNull(automationArtifacts.closedAt),
      ];
      // DISTINCT ON keeps the first row per action id; ordering by
      // `created_at DESC` within each action makes that the newest. Served by
      // the (automation_id, context_key, artifact_type, created_at) index.
      const rows = await db
        .selectDistinctOn([automationArtifacts.actionId])
        .from(automationArtifacts)
        .where(and(...filters))
        .orderBy(
          automationArtifacts.actionId,
          desc(automationArtifacts.createdAt),
        );
      return rows.map((row) => mapRow(row));
    },

    async findLatest(input) {
      if (input.keys !== undefined && input.keys.length === 0) return;
      const filters = [
        eq(automationArtifacts.artifactType, input.artifactType),
        input.source.kind === "automation"
          ? eq(automationArtifacts.automationId, input.source.automationId)
          : readScopeSql({
              scope: input.source.scope,
              column: automationArtifacts.automationId,
            }),
        input.keys === undefined
          ? undefined
          : inArray(automationArtifacts.key, [...input.keys]),
        stateFilter(input.state),
      ];
      // Served by (automation_id, artifact_type, key, created_at) for one
      // automation and (artifact_type, key, created_at) across automations.
      const [row] = await db
        .select()
        .from(automationArtifacts)
        .where(and(...filters))
        .orderBy(desc(automationArtifacts.createdAt), desc(automationArtifacts.id))
        .limit(1);
      return row ? mapRow(row) : undefined;
    },

    async getById(artifactId) {
      const [row] = await db
        .select()
        .from(automationArtifacts)
        .where(eq(automationArtifacts.id, artifactId))
        .limit(1);
      return row ? mapRow(row) : undefined;
    },

    async close({ artifactId, automationId }) {
      const rows = await db
        .update(automationArtifacts)
        .set({ closedAt: new Date() })
        .where(
          and(
            eq(automationArtifacts.id, artifactId),
            eq(automationArtifacts.automationId, automationId),
            isNull(automationArtifacts.closedAt),
          ),
        )
        .returning({ id: automationArtifacts.id });
      return rows.length > 0;
    },

    async closeByLifecycleEntity({ markers, artifactTypes }) {
      if (markers.length === 0 || artifactTypes.length === 0) return 0;
      const rows = await db
        .update(automationArtifacts)
        .set({ closedAt: new Date() })
        .where(
          and(
            inArray(automationArtifacts.lifecycleEntity, [...markers]),
            inArray(automationArtifacts.artifactType, [...artifactTypes]),
            isNull(automationArtifacts.closedAt),
          ),
        )
        .returning({ id: automationArtifacts.id });
      return rows.length;
    },

    async backfillLifecycleEntity({ artifactType, entityKind, idField }) {
      const entityId = sql<string>`${automationArtifacts.data} ->> ${idField}`;
      const rows = await db
        .update(automationArtifacts)
        .set({
          lifecycleEntity: sql`${entityKind} || ':' || (${entityId})`,
        })
        .where(
          and(
            eq(automationArtifacts.artifactType, artifactType),
            isNull(automationArtifacts.lifecycleEntity),
            isNull(automationArtifacts.closedAt),
            sql`coalesce(${entityId}, '') <> ''`,
          ),
        )
        .returning({ id: automationArtifacts.id, entityId });
      return rows;
    },

    async openLifecycleEntityIds({ artifactType, entityKind }) {
      const prefix = `${entityKind}:`;
      const rows = await db
        .selectDistinct({ marker: automationArtifacts.lifecycleEntity })
        .from(automationArtifacts)
        .where(
          and(
            eq(automationArtifacts.artifactType, artifactType),
            isNull(automationArtifacts.closedAt),
            isNotNull(automationArtifacts.lifecycleEntity),
          ),
        );
      return rows
        .map((row) => row.marker)
        .filter((marker): marker is string => marker?.startsWith(prefix) === true)
        .map((marker) => marker.slice(prefix.length));
    },

    async list(input) {
      const cursor = input.cursor ? decodeArtifactCursor(input.cursor) : undefined;
      const filters = [
        readScopeSql({ scope: input.scope, column: automationArtifacts.automationId }),
        input.automationId
          ? eq(automationArtifacts.automationId, input.automationId)
          : undefined,
        input.key ? eq(automationArtifacts.key, input.key) : undefined,
        input.type ? eq(automationArtifacts.artifactType, input.type) : undefined,
        stateFilter(input.state),
        cursor
          ? sql`(${automationArtifacts.createdAt}, ${automationArtifacts.id}) < (${cursor.createdAt}::timestamp, ${cursor.id})`
          : undefined,
      ];
      const rows = await db
        .select({
          artifact: automationArtifacts,
          automationName: automations.name,
          createdAtText: sql<string>`${automationArtifacts.createdAt}::text`,
        })
        .from(automationArtifacts)
        .innerJoin(automations, eq(automations.id, automationArtifacts.automationId))
        .where(and(...filters))
        .orderBy(desc(automationArtifacts.createdAt), desc(automationArtifacts.id))
        .limit(input.limit + 1);
      const page = rows.slice(0, input.limit);
      const last = page.at(-1);
      return {
        items: page.map((row) => ({
          ...mapRow(row.artifact),
          automationName: row.automationName,
        })),
        nextCursor:
          rows.length > input.limit && last
            ? encodeArtifactCursor({
                createdAt: last.createdAtText,
                id: last.artifact.id,
              })
            : null,
      };
    },
  };
}
