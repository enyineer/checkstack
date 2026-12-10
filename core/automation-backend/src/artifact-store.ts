import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import { automationArtifacts } from "./schema";
import type { RunSecretRegistry } from "./dispatch/run-secret-registry";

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
  /** Durable lookup key (typically incidentId). */
  contextKey: string | null;
}

export interface PersistedArtifact {
  id: string;
  automationId: string;
  runId: string;
  stepId: string;
  actionId: string | null;
  artifactType: string;
  data: Record<string, unknown>;
  contextKey: string | null;
  closedAt: Date | null;
  createdAt: Date;
}

/**
 * Persistence interface for artifacts. The dispatch engine writes a row on
 * every successful action that declares `produces` (after validating it
 * against the type's schema); consumers read through the lookups below.
 *
 * "Open" here means NOT EXPLICITLY CLOSED (`closed_at IS NULL`). The lookups
 * skip closed artifacts, but nothing closes one yet: the artifact lifecycle (a
 * type's closing rules, a `close_artifact` step) is the next workstream, so
 * today every artifact counts as open. The filter is what
 * {@link ArtifactStore.markClosed} will drive.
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
   * Mark an artifact closed so the lookups above skip it. No production code
   * calls this yet; the artifact lifecycle workstream adds the callers.
   */
  markClosed(artifactId: string): Promise<void>;
}

export function createArtifactStore(
  db: SafeDatabase<{ automationArtifacts: typeof automationArtifacts }>,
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
  const mapRow = (
    row: typeof automationArtifacts.$inferSelect,
  ): PersistedArtifact => ({
    id: row.id,
    automationId: row.automationId,
    runId: row.runId,
    stepId: row.stepId,
    actionId: row.actionId,
    artifactType: row.artifactType,
    data: row.data,
    contextKey: row.contextKey,
    closedAt: row.closedAt,
    createdAt: row.createdAt,
  });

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
          contextKey: input.contextKey,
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

    async markClosed(artifactId) {
      await db
        .update(automationArtifacts)
        .set({ closedAt: new Date() })
        .where(eq(automationArtifacts.id, artifactId));
    },
  };
}
