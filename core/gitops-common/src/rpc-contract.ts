import {
  createClientDefinition,
  ResourceIdSchema,
  PaginatedResult,
  PaginationInput,
  proc,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { gitopsAccess } from "./access";
import {
  provenanceSchema,
  provenanceEventSchema,
  provenanceStatusSchema,
  deletionPolicySchema,
} from "./provenance-types";
import { z } from "zod";
import { kindDescriptionSchema, kindVariantSchema } from "./kind-description";
import { manifestValidationResultSchema } from "./manifest-validation";
import { projectKindForAi, projectKindListForAi } from "./kind-ai-projection";

const kindSchema = z
  .string()
  .min(1)
  .max(100)
  .describe("Entity kind, for example System.");

export const gitopsContract = {
  // ═══════════════════════════════════════════════════════════════════════════
  // PROVENANCE QUERIES (public read access)
  // ═══════════════════════════════════════════════════════════════════════════

  /** Check if an entity is GitOps-managed. Used by frontends to lock editors. */
  getProvenance: proc({
    ai: {
      effect: "read",
      description:
        "Check whether one entity is managed from a repository, and if so which provider and file own it. Edits to managed entities are locked. Look up by kind plus entity name or entity id.",
    },
    operationType: "query",
    userType: "public",
    // Provenance lookups power the lock indicators in every editor, so they
    // sit on the DEFAULT `provenance.read` rule - not on `provider.read`,
    // which admin-gates the GitOps page.
    access: [gitopsAccess.provenance.read],
  })
    .input(
      z.object({
        kind: kindSchema,
        /** Look up by envelope entity name. */
        entityName: z
          .string()
          .min(1)
          .max(255)
          .optional()
          .describe("Entity name from the manifest."),
        /** Look up by plugin-specific entity ID (e.g., catalog system UUID). */
        entityId: ResourceIdSchema
          .optional()
          .describe("Platform entity id, for example a catalog system id."),
      }),
    )
    .output(provenanceSchema.nullable()),

  /** List provenance entries (paginated), optionally filtered by status, provider or kind. */
  listProvenance: proc({
    ai: {
      effect: "read",
      description:
        "List the entities managed from a repository, optionally filtered by sync status or provider id.",
    },
    operationType: "query",
    userType: "public",
    // Same default `provenance.read` rule as getProvenance (see above).
    access: [gitopsAccess.provenance.read],
  })
    .input(
      PaginationInput.extend({
        status: provenanceStatusSchema
          .optional()
          .describe("Only entries with this sync status."),
        providerId: ResourceIdSchema
          .optional()
          .describe("Only entries of this provider, from gitops.listProviders."),
        kind: kindSchema.optional().describe("Only entries of this entity kind."),
      }),
    )
    .output(PaginatedResult(provenanceSchema)),

  /**
   * Every entity currently synced from a repository (the ones whose editors
   * are locked), for the lock indicators of list pages. Capped; `truncated`
   * says whether more exist than were returned.
   */
  listSyncedProvenance: proc({
    docs: {
      summary: "Bulk-list which entities are managed by GitOps (for editor lock indicators)",
      description: "Public-facing bulk lookup that powers the lock icons in editors. Agents page through `gitops.listProvenance` instead.",
    },
    ai: {
      exclude:
        "Bulk lookup that powers editor lock indicators; agents page through {{tool:gitops.listProvenance}} instead.",
    },
    operationType: "query",
    userType: "public",
    access: [gitopsAccess.provenance.read],
  })
    .input(
      z.object({
        kind: kindSchema
          .optional()
          .describe("Only entries of this entity kind."),
      }),
    )
    .output(
      z.object({
        items: z.array(provenanceSchema),
        truncated: z
          .boolean()
          .describe("true when more synced entries exist than were returned."),
      }),
    ),

  /**
   * Sync history of one GitOps-managed entity, newest first. Backs the system
   * hub's "Recent changes" (GitOps syncs of a system and its health checks).
   */
  listProvenanceEvents: proc({
    ai: {
      effect: "read",
      description:
        "List the sync history of one entity managed from a repository, newest first: when it was created, updated or deleted from the repository and which syncs failed, with the content hash. Look up by kind (for example System or HealthCheck) and entity id. Use {{tool:gitops.getProvenance}} for the current sync state.",
    },
    operationType: "query",
    userType: "public",
    // Same default `provenance.read` rule as getProvenance: provenance facts
    // are shown next to every managed entity, not only on the admin page.
    access: [gitopsAccess.provenance.read],
  })
    .input(
      z.object({
        kind: kindSchema,
        /** One or more plugin-specific entity ids of that kind. */
        entityIds: z.array(ResourceIdSchema).min(1).max(100),
        limit: z.number().int().min(1).max(100).default(20).describe("Maximum events to return."),
        /** Only events strictly older than this (paging backwards). */
        before: z.coerce.date().optional(),
      }),
    )
    .output(z.object({ events: z.array(provenanceEventSchema) })),

  // ═══════════════════════════════════════════════════════════════════════════
  // PROVIDER MANAGEMENT (admin)
  // ═══════════════════════════════════════════════════════════════════════════

  /** List all configured providers. */
  listProviders: proc({
    ai: {
      effect: "read",
      description:
        "List the configured repository sync providers (GitHub or GitLab) with their target, path pattern, sync interval, deletion policy and last sync result.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [gitopsAccess.provider.read],
  }).output(
    z.array(
      z.object({
        id: z.string().max(255).describe("Provider id."),
        type: z.enum(["github", "gitlab"]).describe("Repository host type."),
        target: z.string().max(500).describe("Repository, owner/name or project path."),
        pathPattern: z.string().max(1000).describe("Glob of the manifest files to sync."),
        baseUrl: z.string().max(2000).nullable().describe("API base URL for self-hosted instances."),
        syncInterval: z.number().int().describe("Seconds between syncs."),
        deletionPolicy: deletionPolicySchema,
        lastSyncAt: z.date().nullable(),
        lastSyncError: z.string().max(10_000).nullable(),
        createdAt: z.date(),
      }),
    ),
  ),

  /** Create a new GitOps provider. */
  createProvider: proc({
    ai: {
      effect: "mutate",
      description:
        "Create a repository sync provider that reconciles entities from a repository. Optionally accepts an auth token, which is stored and never returned.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [gitopsAccess.provider.manage],
  })
    .input(
      z.object({
        type: z.enum(["github", "gitlab"]).describe("Repository host type."),
        target: z
          .string()
          .min(1)
          .max(500)
          .describe("Repository, owner/name for GitHub or project path for GitLab."),
        pathPattern: z
          .string()
          .min(1)
          .max(1000)
          .describe("Glob of the manifest files to sync, for example checkstack/**/*.yaml."),
        baseUrl: z
          .string()
          .url()
          .max(2000)
          .optional()
          .describe("API base URL; only for self-hosted GitHub Enterprise or GitLab."),
        authToken: z
          .string()
          .max(4096)
          .optional()
          .describe("Access token for the repository. Stored encrypted, never returned."),
        syncInterval: z
          .number()
          .int()
          .min(60)
          .max(86_400)
          .optional()
          .describe("Seconds between syncs (60 to 86400, default 300)."),
        deletionPolicy: deletionPolicySchema
          .optional()
          .describe("What happens to entities whose file disappears: orphan keeps them, auto deletes them."),
      }),
    )
    .output(z.object({ id: z.string() })),

  /** Update an existing provider. */
  updateProvider: proc({
    ai: {
      effect: "mutate",
      description:
        "Update a repository sync provider's target, path pattern, base URL, token, interval or deletion policy. Find ids with {{tool:gitops.listProviders}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [gitopsAccess.provider.manage],
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Provider id, from gitops.listProviders."),
        data: z.object({
          target: z.string().min(1).max(500).optional().describe("New repository."),
          pathPattern: z.string().min(1).max(1000).optional().describe("New manifest glob."),
          baseUrl: z.string().url().max(2000).nullable().optional().describe("New API base URL; null clears it."),
          authToken: z.string().max(4096).nullable().optional().describe("New access token; null clears it."),
          syncInterval: z.number().int().min(60).max(86_400).optional().describe("New seconds between syncs."),
          deletionPolicy: deletionPolicySchema.optional(),
        }),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /** Delete a provider and all its provenance entries. */
  deleteProvider: proc({
    ai: {
      effect: "destructive",
      description:
        "Delete a repository sync provider together with all of its provenance entries. Find ids with {{tool:gitops.listProviders}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [gitopsAccess.provider.manage],
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema.describe("Provider id, from gitops.listProviders.") }))
    .output(z.object({ success: z.boolean() })),

  /** Trigger a manual sync for a provider. */
  triggerSync: proc({
    ai: {
      effect: "mutate",
      description:
        "Trigger an immediate sync for a provider instead of waiting for its interval. Find provider ids with {{tool:gitops.listProviders}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [gitopsAccess.provider.operate],
  })
    .input(z.object({ providerId: ResourceIdSchema.describe("Provider id, from gitops.listProviders.") }))
    .output(z.object({ success: z.boolean() })),

  /** Confirm deletion of an orphaned entity. */
  confirmOrphanDeletion: proc({
    ai: {
      effect: "destructive",
      description:
        "Confirm deletion of an entity whose source file disappeared from the repository; the entity itself is deleted. Find provenance ids with {{tool:gitops.listProvenance}} (status orphaned).",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [gitopsAccess.provider.manage],
  })
    .input(z.object({ provenanceId: ResourceIdSchema.describe("Provenance id, from gitops.listProvenance.") }))
    .output(z.object({ success: z.boolean() })),

  /** Dismiss orphan status (keep entity, remove provenance tracking). */
  dismissOrphan: proc({
    ai: {
      effect: "mutate",
      description:
        "Dismiss an orphaned entity: keep the entity and stop tracking its provenance. Find provenance ids with {{tool:gitops.listProvenance}} (status orphaned).",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [gitopsAccess.provider.manage],
  })
    .input(z.object({ provenanceId: ResourceIdSchema.describe("Provenance id, from gitops.listProvenance.") }))
    .output(z.object({ success: z.boolean() })),

  // ═══════════════════════════════════════════════════════════════════════════
  // SERVICE INTERFACE (backend-to-backend)
  // ═══════════════════════════════════════════════════════════════════════════

  /** Resolve a secret by name. Used internally by the reconciliation engine. */
  resolveSecret: proc({
    docs: {
      summary: "Resolve a GitOps secret by name to its value (service only)",
      description: "Backend-to-backend call used while applying synced entities that reference a secret.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(z.object({ name: ResourceIdSchema.describe("Secret name.") }))
    .output(z.object({ value: z.string() })),

  // ═══════════════════════════════════════════════════════════════════════════
  // KIND REGISTRY (browsing)
  // ═══════════════════════════════════════════════════════════════════════════

  /** List all registered entity kinds with their docs, spec schemas and extensions. */
  listKinds: proc({
    ai: {
      effect: "read",
      description:
        "List the entity kinds that can be written in a GitOps manifest (System, Healthcheck, SLO, ...): one short row per kind with the plugin that owns it, a one-line summary, the kinds it depends on and the extension namespaces it accepts. This is the first step of writing a manifest; read a kind in full with {{tool:gitops.getKind}}, then check the draft with {{tool:gitops.validateManifest}}.",
      projectResult: projectKindListForAi,
    },
    operationType: "query",
    userType: "authenticated",
    access: [gitopsAccess.kinds.read],
  }).output(z.array(kindDescriptionSchema)),

  /** One kind in full: docs, examples, JSON Schemas, extensions. */
  getKind: proc({
    ai: {
      effect: "read",
      description:
        "Read one GitOps kind in full: what it represents, when to use it, a complete and a minimal example manifest, the JSON Schema of metadata, spec and each extension namespace, how its references to other kinds resolve, which kinds must exist first, how secrets are referenced and what a sync does with it. Pass the kind name from {{tool:gitops.listKinds}}. Polymorphic fields (a strategy config, an action config) list their variants here; read one with {{tool:gitops.getKindVariant}}. Check a draft with {{tool:gitops.validateManifest}}.",
      projectResult: projectKindForAi,
    },
    operationType: "query",
    userType: "authenticated",
    access: [gitopsAccess.kinds.read],
  })
    .input(
      z.object({
        kind: kindSchema.describe("Kind name, for example System. Case-sensitive."),
        apiVersion: z
          .string()
          .max(100)
          .optional()
          .describe("apiVersion of the kind; defaults to the only registered version."),
      }),
    )
    .output(kindDescriptionSchema),

  /** The JSON Schema of one variant of a polymorphic field of a kind. */
  getKindVariant: proc({
    ai: {
      effect: "read",
      description:
        "Read the JSON Schema of one variant of a polymorphic field of a GitOps kind, for example the config of one health check strategy (fieldPath config) or of one automation action (fieldPath actions[].config). Get the fieldPath and variantId values from the variants list of {{tool:gitops.getKind}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [gitopsAccess.kinds.read],
  })
    .input(
      z.object({
        kind: kindSchema.describe("Kind name, from gitops.listKinds."),
        fieldPath: z
          .string()
          .min(1)
          .max(200)
          .describe("Field the variant documents, from the variants list of gitops.getKind."),
        variantId: z
          .string()
          .min(1)
          .max(200)
          .describe("Variant id, from the variants list of gitops.getKind."),
      }),
    )
    .output(kindVariantSchema),

  /** Validate manifest text against the live registry. Read-only. */
  validateManifest: proc({
    ai: {
      effect: "read",
      description:
        "Check GitOps manifest YAML (one or more documents separated by ---) with the same rules a real sync applies, without writing anything. Returns EVERY problem at once, each with the document, the path, a message and a fix, plus what a sync would do per document (create, update, unchanged), which references resolve, which secrets exist and the order documents are applied in. Always call this on a draft before committing it; draft from {{tool:gitops.getKind}}.",
    },
    // A mutation only because the manifest text is too large for a query string.
    operationType: "mutation",
    userType: "authenticated",
    // An authoring aid: anyone who can write a manifest (a global manager or a
    // team-scoped one) must be able to check it, so it needs only the default
    // `kinds.read` rule - NOT `provider.read` (which team managers lack). It
    // returns nothing `provenance.read` (also a default) does not already show,
    // and never a secret value.
    access: [gitopsAccess.kinds.read],
  })
    .input(
      z.object({
        content: z
          .string()
          .min(1)
          .max(1_000_000)
          .describe("Manifest YAML. May contain several documents separated by ---."),
      }),
    )
    .output(manifestValidationResultSchema),
};

export type GitOpsContract = typeof gitopsContract;

/** Export client definition for type-safe forPlugin usage. */
export const GitOpsApi = createClientDefinition(gitopsContract, pluginMetadata);
