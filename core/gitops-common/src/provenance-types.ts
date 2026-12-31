import { z } from "zod";

export const provenanceStatusSchema = z.enum(["synced", "error", "orphaned"]);
export type ProvenanceStatus = z.infer<typeof provenanceStatusSchema>;

export const DELETION_POLICIES = ["orphan", "auto"] as const;
export const deletionPolicySchema = z.enum(DELETION_POLICIES);

export const provenanceSchema = z.object({
  id: z.string().max(255).describe("Provenance entry id."),
  apiVersion: z.string().max(100).describe("API version of the manifest."),
  namespace: z
    .string()
    .max(255)
    .describe("Namespace of the kind, checkstack.dev for Checkstack's own."),
  kind: z.string().max(100).describe("Entity kind, for example System."),
  entityName: z.string().max(255).describe("Name of the entity in the manifest."),
  entityTitle: z
    .string()
    .nullable()
    .optional()
    .describe("Human title of the entity from the manifest (`metadata.title`), when it has one."),
  /** Plugin-specific entity ID (e.g., catalog system UUID). Set by the reconciler engine. */
  entityId: z.string().max(255).describe("Id of the platform entity the manifest created."),
  providerId: z.string().max(255).describe("Provider that syncs the entity."),
  repository: z.string().max(500).describe("Repository the manifest lives in."),
  filePath: z.string().max(1000).describe("Path of the manifest file in the repository."),
  /**
   * Browsable web URL pointing to the entity's defining file in its source
   * provider, derived from the provider type, baseUrl, repository and filePath.
   * Null when the URL cannot be safely derived (unknown baseUrl shape, etc.).
   */
  sourceUrl: z.string().nullable(),
  lastSyncHash: z.string(),
  status: provenanceStatusSchema,
  errorMessage: z.string().nullable(),
  /** Warnings about unresolved secret templates in non-secret fields. */
  warnings: z.array(z.string()),
  lastSyncedAt: z.date(),
  createdAt: z.date(),
});

export type Provenance = z.infer<typeof provenanceSchema>;

/** Outcome of one sync of a GitOps-managed entity. */
export const provenanceEventOutcomeSchema = z.enum([
  /** First reconcile: the entity was created from the repository. */
  "created",
  /** The source changed and the entity was updated from it. */
  "updated",
  /** The reconcile failed; the entity kept its previous state. */
  "failed",
  /** The entity was deleted because its source file disappeared. */
  "deleted",
]);
export type ProvenanceEventOutcome = z.infer<typeof provenanceEventOutcomeSchema>;

/**
 * One entry of a GitOps-managed entity's sync history. Appended only when the
 * source content changed (a new hash), the reconcile failed, or the entity was
 * deleted - never for a no-op resync of the same hash.
 */
export const provenanceEventSchema = z.object({
  id: z.string(),
  namespace: z.string(),
  kind: z.string(),
  entityId: z.string(),
  entityName: z.string(),
  providerId: z.string(),
  repository: z.string(),
  filePath: z.string(),
  at: z.date(),
  /** Content hash synced (empty for a failed or deleted entry). */
  hash: z.string(),
  /** Hash before this sync; null on the first sync. */
  previousHash: z.string().nullable(),
  outcome: provenanceEventOutcomeSchema,
  /** Error text of a failed sync. */
  errorMessage: z.string().nullable(),
});
export type ProvenanceEvent = z.infer<typeof provenanceEventSchema>;
