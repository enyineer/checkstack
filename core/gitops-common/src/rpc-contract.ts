import { createClientDefinition, proc } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { gitopsAccess } from "./access";
import {
  provenanceSchema,
  provenanceEventSchema,
  provenanceStatusSchema,
  deletionPolicySchema,
} from "./provenance-types";
import { secretNameSchema } from "./secret-field";
import { z } from "zod";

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
    .input(z.object({
      kind: z.string(),
      /** Look up by envelope entity name. */
      entityName: z.string().optional(),
      /** Look up by plugin-specific entity ID (e.g., catalog system UUID). */
      entityId: z.string().optional(),
    }))
    .output(provenanceSchema.nullable()),

  /** List all provenance entries, optionally filtered by status. */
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
      z
        .object({
          status: provenanceStatusSchema.optional(),
          providerId: z.string().optional(),
        })
        .optional(),
    )
    .output(z.array(provenanceSchema)),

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
        kind: z.string(),
        /** One or more plugin-specific entity ids of that kind. */
        entityIds: z.array(z.string()).min(1).max(100),
        limit: z.number().int().min(1).max(100).default(20),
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
        id: z.string(),
        type: z.enum(["github", "gitlab"]),
        target: z.string(),
        pathPattern: z.string(),
        baseUrl: z.string().nullable(),
        syncInterval: z.number(),
        deletionPolicy: deletionPolicySchema,
        lastSyncAt: z.date().nullable(),
        lastSyncError: z.string().nullable(),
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
        type: z.enum(["github", "gitlab"]),
        target: z.string().min(1),
        pathPattern: z.string().min(1),
        baseUrl: z.string().optional(),
        authToken: z.string().optional(),
        syncInterval: z.number().int().min(60).optional(),
        deletionPolicy: deletionPolicySchema.optional(),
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
        id: z.string(),
        data: z.object({
          target: z.string().min(1).optional(),
          pathPattern: z.string().min(1).optional(),
          baseUrl: z.string().nullable().optional(),
          authToken: z.string().nullable().optional(),
          syncInterval: z.number().int().min(60).optional(),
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
    .input(z.object({ id: z.string() }))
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
    access: [gitopsAccess.provider.manage],
  })
    .input(z.object({ providerId: z.string() }))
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
    .input(z.object({ provenanceId: z.string() }))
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
    .input(z.object({ provenanceId: z.string() }))
    .output(z.object({ success: z.boolean() })),

  // ═══════════════════════════════════════════════════════════════════════════
  // SECRET MANAGEMENT (DEPRECATED)
  //
  // These are proxies onto the central Secrets platform (one store). They are
  // deprecated and will be removed in the next minor release: use the
  // `secrets.*` procedures (`listSecrets`, `createSecret`, `setSecret`,
  // `deleteSecret`, `getSecretUsage`), which add team ownership, rotation
  // policy and delete-while-in-use protection. Role grants of
  // `gitops.secret.*` were copied to `secrets.secret.*` by an auth migration.
  // Excluded from AI so agents use the one secrets surface.
  // ═══════════════════════════════════════════════════════════════════════════

  /** List secret names (never values). */
  listSecrets: proc({
    ai: {
      exclude:
        "Deprecated GitOps proxy of the Secrets platform; agents use secrets.listSecrets instead.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [gitopsAccess.secret.read],
  }).output(
    z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string().nullable(),
        createdAt: z.date(),
        updatedAt: z.date(),
      }),
    ),
  ),

  /** Create a new secret. */
  createSecret: proc({
    ai: {
      exclude:
        "Deprecated GitOps proxy of the Secrets platform; agents use secrets.createSecret instead.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [gitopsAccess.secret.manage],
  })
    .input(
      z.object({
        name: secretNameSchema,
        value: z.string().min(1),
        description: z.string().optional(),
      }),
    )
    .output(z.object({ id: z.string(), name: z.string() })),

  /** Rotate (update) a secret's value. */
  rotateSecret: proc({
    ai: {
      exclude:
        "Deprecated GitOps proxy of the Secrets platform; agents use secrets.setSecret instead.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [gitopsAccess.secret.manage],
  })
    .input(
      z.object({
        id: z.string(),
        value: z.string().min(1),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /** Delete a secret. */
  deleteSecret: proc({
    ai: {
      exclude:
        "Deprecated GitOps proxy of the Secrets platform; agents use secrets.deleteSecret instead.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [gitopsAccess.secret.manage],
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: z.string() }))
    .output(z.object({ success: z.boolean() })),

  // ═══════════════════════════════════════════════════════════════════════════
  // SERVICE INTERFACE (backend-to-backend)
  // ═══════════════════════════════════════════════════════════════════════════

  /** Resolve a secret by name. Used internally by the reconciliation engine. */
  resolveSecret: proc({
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(z.object({ name: z.string() }))
    .output(z.object({ value: z.string() })),

  /** Look up which entities reference a given secret. */
  getSecretUsage: proc({
    ai: {
      exclude:
        "Deprecated GitOps proxy of the Secrets platform; agents use secrets.getSecretUsage instead.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [gitopsAccess.secret.read],
  })
    .input(z.object({ secretName: z.string() }))
    .output(
      z.array(
        z.object({
          kind: z.string(),
          entityName: z.string(),
          repository: z.string(),
          filePath: z.string(),
        }),
      ),
    ),

  // ═══════════════════════════════════════════════════════════════════════════
  // KIND REGISTRY (browsing)
  // ═══════════════════════════════════════════════════════════════════════════

  /** List all registered entity kinds with their spec schemas and extensions. */
  listKinds: proc({
    ai: {
      effect: "read",
      description:
        "List the entity kinds that can be managed from a repository, with their metadata and spec JSON schemas and extensions. Use this to author a valid manifest.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [gitopsAccess.kinds.read],
  }).output(
    z.array(
      z.object({
        apiVersion: z.string(),
        kind: z.string(),
        metadataSchema: z.record(z.string(), z.unknown()),
        specSchema: z.record(z.string(), z.unknown()),
        extensions: z.array(
          z.object({
            namespace: z.string(),
            specSchema: z.record(z.string(), z.unknown()),
          }),
        ),
        specSchemaDocumentation: z.array(
          z.object({
            fieldPath: z.string(),
            variantId: z.string().optional(),
            label: z.string(),
            description: z.string().optional(),
            specSchema: z.record(z.string(), z.unknown()),
            conditions: z.array(z.object({
              fieldPath: z.string(),
              variantIds: z.array(z.string()),
            })).optional(),
          }),
        ),
      }),
    ),
  ),
};

export type GitOpsContract = typeof gitopsContract;

/** Export client definition for type-safe forPlugin usage. */
export const GitOpsApi = createClientDefinition(gitopsContract, pluginMetadata);
