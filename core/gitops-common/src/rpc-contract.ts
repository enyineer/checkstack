import {
  createClientDefinition,
  ResourceIdSchema,
  PaginatedResult,
  PaginationInput,
  proc,
  registryConfig,
  pluginIconSchema,
  whenInput,
} from "@checkstack/common";
import { gitopsProviderTypeRegistry, providerTypeInfoSchema } from "./provider-types";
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

/** The namespace that goes with a kind name; Checkstack's own when left out. */
const namespaceSchema = z
  .string()
  .min(1)
  .max(255)
  .optional()
  .describe(
    "Namespace of the kind (the part of its apiVersion before the slash). Leave it out for Checkstack's own kinds.",
  );

export const gitopsContract = {
  // ═══════════════════════════════════════════════════════════════════════════
  // PROVENANCE QUERIES (public read access)
  // ═══════════════════════════════════════════════════════════════════════════

  /** Check if an entity is GitOps-managed. Used by frontends to lock editors. */
  getProvenance: proc({
    ai: {
      label: "Get GitOps provenance",
      effect: "read",
      description:
        "Check whether one entity is managed from a repository, and if so which provider and file own it. Edits to managed entities are locked. Look up by kind plus entity name or entity id.",
    },
    userType: "public",
    // Provenance lookups power the lock indicators in every editor, so they
    // sit on the DEFAULT `provenance.read` rule - not on `provider.read`,
    // which admin-gates the GitOps page.
    access: [gitopsAccess.provenance.read],
    accessNote: {
      summary:
        "Returns null unless the caller can read the managed object (the kind's read rule, globally or through a team grant); holders of gitops.provider.read see every entry.",
    },
  })
    .input(
      z.object({
        kind: kindSchema,
        namespace: namespaceSchema,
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
      label: "List GitOps provenance",
      effect: "read",
      description:
        "List the entities managed from a repository, optionally filtered by sync status or provider id.",
    },
    userType: "public",
    // Same default `provenance.read` rule as getProvenance (see above).
    access: [gitopsAccess.provenance.read],
    accessNote: {
      summary:
        "Rows are filtered in the handler to objects the caller can read (each kind's read rule, globally or through a team grant); placeholder rows of objects that do not exist yet and kinds without a read rule are shown only to holders of gitops.provider.read, who see every row.",
    },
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
        namespace: namespaceSchema,
      }),
    )
    .output(PaginatedResult(provenanceSchema)),

  /**
   * Every entity a repository manages (the ones whose editors are locked),
   * whatever its last sync did, for the lock indicators of list pages. Capped;
   * `truncated` says whether more exist than were returned.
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
    accessNote: {
      summary:
        "Rows are filtered in the handler to objects the caller can read (each kind's read rule, globally or through a team grant); placeholder rows of objects that do not exist yet and kinds without a read rule are shown only to holders of gitops.provider.read, who see every row.",
    },
  })
    .input(
      z.object({
        kind: kindSchema
          .optional()
          .describe("Only entries of this entity kind."),
        namespace: namespaceSchema,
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
      label: "List GitOps provenance events",
      effect: "read",
      description:
        "List the sync history of one entity managed from a repository, newest first: when it was created, updated or deleted from the repository and which syncs failed, with the content hash. Look up by kind (for example System or HealthCheck) and entity id. Use {{tool:gitops.getProvenance}} for the current sync state.",
    },
    userType: "public",
    // Same default `provenance.read` rule as getProvenance: provenance facts
    // are shown next to every managed entity, not only on the admin page.
    access: [gitopsAccess.provenance.read],
    accessNote: {
      summary:
        "Events are returned only for entity ids the caller can read (the kind's read rule, globally or through a team grant); other ids are dropped. Holders of gitops.provider.read see every id.",
    },
  })
    .input(
      z.object({
        kind: kindSchema,
        namespace: namespaceSchema,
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

  /** The repository provider types this instance supports, with their config forms. */
  listProviderTypes: proc({
    ai: {
      label: "List GitOps provider types",
      effect: "read",
      description:
        "List the repository provider types (for example GitHub, GitLab) available on this instance, each with the JSON Schema of its config. Read it before {{tool:gitops.createProvider}} to know which fields a provider needs.",
    },
    userType: "authenticated",
    access: [gitopsAccess.provider.read],
  }).output(z.array(providerTypeInfoSchema)),

  /** List all configured providers. */
  listProviders: proc({
    ai: {
      label: "List GitOps providers",
      effect: "read",
      description:
        "List the configured repository sync providers with their type, target, path pattern, sync interval, deletion policy and last sync result.",
    },
    userType: "authenticated",
    access: [gitopsAccess.provider.read],
  }).output(
    z.array(
      z.object({
        id: z.string().max(255).describe("Provider id."),
        type: z.string().max(200).describe("Qualified provider type id (for example gitops-github.github)."),
        typeIcon: pluginIconSchema
          .optional()
          .describe("Icon the provider's type declares (absent when the type is not installed)."),
        target: z.string().max(500).describe("Repository, owner/name or project path."),
        pathPattern: z.string().max(1000).describe("Glob of the manifest files to sync."),
        baseUrl: z.string().max(2000).nullable().describe("API base URL for self-hosted instances."),
        hasAuthToken: z.boolean().describe("Whether an access token is stored (it is never returned)."),
        syncInterval: z.number().int().describe("Seconds between syncs."),
        deletionPolicy: deletionPolicySchema,
        config: z
          .record(z.string(), z.unknown())
          .describe("The provider's type-specific config (secret fields are never returned)."),
        lastSyncAt: z.date().nullable(),
        lastSyncError: z.string().max(10_000).nullable(),
        createdAt: z.date(),
      }),
    ),
  ),

  /**
   * A dry run of a provider sync (plan v2): read the provider's source with the
   * same runtime config a real sync uses and return a readable plan of what a
   * sync would create, update and orphan, without writing anything. The plan is
   * the provider type's own JSON; a type without a preview reports
   * `supported: false`.
   */
  previewProviderSync: proc({
    ai: {
      label: "Preview GitOps provider sync",
      effect: "read",
      description:
        "Preview what a repository sync would do without writing anything: read the provider's source and return a create / update / orphan plan. Find a provider id with {{tool:gitops.listProviders}}; check a draft provider config with {{tool:gitops.validateManifest}} for Git manifests.",
    },
    userType: "authenticated",
    access: [gitopsAccess.provider.read],
  })
    .input(
      z.object({
        providerId: ResourceIdSchema.describe("Provider id, from gitops.listProviders."),
      }),
    )
    .output(
      z.object({
        supported: z
          .boolean()
          .describe("false when the provider's type offers no preview."),
        ok: z.boolean().describe("false when the source could not be read."),
        plan: z
          .record(z.string(), z.unknown())
          .nullable()
          .describe("The type-specific plan (for example create / update / orphan entries)."),
        error: z.string().nullable().describe("Why the preview failed, when ok is false."),
      }),
    ),

  /** Create a new GitOps provider. */
  createProvider: proc({
    ai: {
      label: "Create GitOps provider",
      effect: "mutate",
      description:
        "Create a repository sync provider that reconciles entities from a repository. Pick the type and read its config fields with {{tool:gitops.listProviderTypes}}. An access token in the config is stored encrypted and never returned.",
      preview: {
        summary: "Add a {input.type} provider for {input.config.target}.",
      },
    },
    userType: "authenticated",
    access: [gitopsAccess.provider.manage],
  })
    .input(
      z.object({
        type: z
          .string()
          .min(1)
          .max(100)
          .describe("Provider type id, as listed by the provider types tool (for example gitops-github.github)."),
        config: registryConfig({ registry: gitopsProviderTypeRegistry, typeField: "type" }).describe(
          "The provider's config: the fields of its type's configSchema (target, pathPattern, authToken, syncInterval in seconds, deletionPolicy, baseUrl).",
        ),
      }),
    )
    .output(z.object({ id: z.string() })),

  /** Update an existing provider. */
  updateProvider: proc({
    ai: {
      label: "Update GitOps provider",
      effect: "mutate",
      names: {
        id: { noun: "provider", read: { procedure: "listProviders", label: "{current.type} {current.target}" } },
      },
      // Without orphaning, a sync deletes what the repository no longer describes.
      destructiveWhen: whenInput({
        schema: z.object({ config: z.record(z.string(), z.unknown()) }),
        is: ({ config }) => config.deletionPolicy === "auto",
      }),
      description:
        "Replace a repository sync provider's config (target, path pattern, base URL, interval, deletion policy). Send the whole config: an omitted optional field is cleared, except authToken, which is kept when omitted. Find ids with {{tool:gitops.listProviders}} and the fields with {{tool:gitops.listProviderTypes}}.",
      preview: {
        summary: "Update the provider for {current.target}.",
        current: {
          procedure: "listProviders",
          args: {},
          match: { field: "id", input: "id" },
          notFound: "No provider has this id.",
        },
        diff: {
          target: "config.target",
          pathPattern: "config.pathPattern",
          baseUrl: "config.baseUrl",
          syncInterval: "config.syncInterval",
          deletionPolicy: "config.deletionPolicy",
        },
      },
    },
    userType: "authenticated",
    access: [gitopsAccess.provider.manage],
    accessNote: {
      summary:
        "Using a saved secret needs more than gitops.provider.manage. A saved token that would go to a changed address must be entered again or cleared, unless the caller holds secrets.secret-reference.operate. Trusted services are exempt.",
    },
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Provider id, from gitops.listProviders."),
        config: registryConfig({
          registry: gitopsProviderTypeRegistry,
          objectIdField: "id",
          secretsKept: true,
        }).describe(
          "The provider's whole config (its type cannot change). Omit authToken to keep the stored token; a new server address needs the token again.",
        ),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /** Delete a provider and all its provenance entries. */
  deleteProvider: proc({
    ai: {
      label: "Delete GitOps provider",
      effect: "destructive",
      names: {
        id: { noun: "provider", read: { procedure: "listProviders", label: "{current.type} {current.target}" } },
      },
      description:
        "Delete a repository sync provider together with all of its provenance entries. Find ids with {{tool:gitops.listProviders}}.",
    },
    userType: "authenticated",
    access: [gitopsAccess.provider.manage],
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema.describe("Provider id, from gitops.listProviders.") }))
    .output(z.object({ success: z.boolean() })),

  /** Trigger a manual sync for a provider. */
  triggerSync: proc({
    ai: {
      label: "Trigger GitOps sync",
      effect: "destructive",
      names: {
        providerId: { noun: "provider", read: { procedure: "listProviders", label: "{current.type} {current.target}" } },
      },
      description:
        "Trigger an immediate sync for a provider instead of waiting for its interval. Find provider ids with {{tool:gitops.listProviders}}.",
    },
    userType: "authenticated",
    access: [gitopsAccess.provider.operate],
  })
    .input(z.object({ providerId: ResourceIdSchema.describe("Provider id, from gitops.listProviders.") }))
    .output(z.object({ success: z.boolean() })),

  /** Confirm deletion of an orphaned entity. */
  confirmOrphanDeletion: proc({
    ai: {
      label: "Delete an item no longer in Git",
      effect: "destructive",
      names: {
        provenanceId: { noun: "entity", read: { procedure: "listProvenance", input: { status: "orphaned", limit: 100 }, items: "items", label: "{current.kind} {current.entityName}" } },
      },
      description:
        "Confirm deletion of an entity whose source file disappeared from the repository; the entity itself is deleted. Find provenance ids with {{tool:gitops.listProvenance}} (status orphaned).",
    },
    userType: "authenticated",
    access: [gitopsAccess.provider.manage],
  })
    .input(z.object({ provenanceId: ResourceIdSchema.describe("Provenance id, from gitops.listProvenance.") }))
    .output(z.object({ success: z.boolean() })),

  /** Dismiss orphan status (keep entity, remove provenance tracking). */
  dismissOrphan: proc({
    ai: {
      label: "Keep an item no longer in Git",
      effect: "mutate",
      names: {
        provenanceId: { noun: "entity", read: { procedure: "listProvenance", input: { status: "orphaned", limit: 100 }, items: "items", label: "{current.kind} {current.entityName}" } },
      },
      description:
        "Dismiss an orphaned entity: keep the entity and stop tracking its provenance. Find provenance ids with {{tool:gitops.listProvenance}} (status orphaned).",
    },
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

  /**
   * A provider's runtime config with its secrets decrypted (service only). Used
   * by a provider's own post-sync work that needs to read the source again
   * (for example the Backstage team sync reading the catalog), so a secret
   * never has to leave the GitOps plugin through a user-facing procedure.
   */
  getProviderRuntimeConfig: proc({
    docs: {
      summary: "Resolve a provider's runtime config, with secrets (service only)",
      description:
        "Backend-to-backend call returning the provider's target, base URL, path pattern, type-specific config and decrypted access token. A user-facing preview runs inside GitOps (`previewProviderSync`); this is only for a provider's own post-sync work.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(z.object({ providerId: ResourceIdSchema.describe("Provider id.") }))
    .output(
      z.object({
        type: z.string(),
        target: z.string(),
        pathPattern: z.string(),
        baseUrl: z.string().nullable(),
        config: z.record(z.string(), z.unknown()),
        authToken: z.string().nullable(),
      }),
    ),

  // ═══════════════════════════════════════════════════════════════════════════
  // KIND REGISTRY (browsing)
  // ═══════════════════════════════════════════════════════════════════════════

  /** List all registered entity kinds with their docs, spec schemas and extensions. */
  listKinds: proc({
    ai: {
      label: "List GitOps kinds",
      effect: "read",
      description:
        "List the entity kinds that can be written in a GitOps manifest (System, Healthcheck, SLO, ...): one short row per kind with the plugin that owns it, a one-line summary, the kinds it depends on and the extension namespaces it accepts. This is the first step of writing a manifest; read a kind in full with {{tool:gitops.getKind}}, then check the draft with {{tool:gitops.validateManifest}}.",
      projectResult: projectKindListForAi,
    },
    userType: "authenticated",
    access: [gitopsAccess.kinds.read],
  }).output(z.array(kindDescriptionSchema)),

  /** One kind in full: docs, examples, JSON Schemas, extensions. */
  getKind: proc({
    ai: {
      label: "Get GitOps kind",
      effect: "read",
      description:
        "Read one GitOps kind in full: what it represents, when to use it, a complete and a minimal example manifest, the JSON Schema of metadata, spec and each extension namespace, how its references to other kinds resolve, which kinds must exist first, how secrets are referenced and what a sync does with it. Pass the kind name from {{tool:gitops.listKinds}}. Polymorphic fields (a strategy config, an action config) list their variants here; read one with {{tool:gitops.getKindVariant}}. Check a draft with {{tool:gitops.validateManifest}}.",
      projectResult: projectKindForAi,
    },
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
          .describe(
            "apiVersion of the kind, to name its namespace. Leave it out for Checkstack's own kinds.",
          ),
      }),
    )
    .output(kindDescriptionSchema),

  /** The JSON Schema of one variant of a polymorphic field of a kind. */
  getKindVariant: proc({
    ai: {
      label: "Get GitOps kind variant",
      effect: "read",
      description:
        "Read the JSON Schema of one variant of a polymorphic field of a GitOps kind, for example the config of one health check strategy (fieldPath config) or of one automation action (fieldPath actions[].config). Get the fieldPath and variantId values from the variants list of {{tool:gitops.getKind}}.",
    },
    userType: "authenticated",
    access: [gitopsAccess.kinds.read],
  })
    .input(
      z.object({
        kind: kindSchema.describe("Kind name, from gitops.listKinds."),
        apiVersion: z
          .string()
          .max(100)
          .optional()
          .describe(
            "apiVersion of the kind, from gitops.listKinds. Leave it out for Checkstack's own kinds.",
          ),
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
      label: "Validate GitOps manifest",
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
    accessNote: {
      summary:
        "The existing-provenance facts in the result (provider, repository, file, sync state) are filtered in the handler to objects the caller can read, the same rule as gitops.listProvenance.",
    },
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

/** Export client definition for type-safe forPlugin usage. */
export const GitOpsApi = createClientDefinition({ plugin: pluginMetadata, contract: gitopsContract });
