import { pluginMetadata } from "@checkstack/gitops-common";
import { z } from "zod";
import { createExtensionPoint } from "@checkstack/backend-api";
import { type Logger } from "@checkstack/common";
import type {
  AccessRule,
  PluginIcon,
  ProcedureWithMeta,
  Text,
} from "@checkstack/common";
import type { EntityEnvelope } from "@checkstack/gitops-common";
import type { KindDocsInput, KindExtensionDocsInput } from "./kind-docs-input";

/**
 * Context passed to reconcile/delete functions.
 * Extended by gitops-backend with concrete service references.
 */
export interface ReconcileContext {
  /** The platform logger, scoped to this reconciliation. */
  logger: Logger;

  /**
   * Resolve a GitOps entity reference to its plugin-specific entity ID.
   * Used by extension reconcilers to look up cross-kind references
   * (e.g., a System extension resolving a Healthcheck ref name → config UUID).
   *
   * `apiVersion` names the namespace of the kind: pass the reference's own.
   *
   * Returns `undefined` if the entity is not found in provenance.
   */
  resolveEntityRef: (params: {
    apiVersion: string;
    kind: string;
    entityName: string;
  }) => Promise<string | undefined>;
  /**
   * Schema-driven secret resolution.
   *
   * Walks the provided Zod schema to find fields annotated with
   * `secret()`, then resolves `${{ secrets.NAME }}`
   * templates **only** in those fields. Non-secret fields are returned as-is.
   *
   * Returns warnings for any templates found in non-secret fields — these
   * templates will NOT be resolved and should be surfaced to the user.
   *
   * Use the plugin's actual typed schema (e.g., the strategy config schema)
   * rather than the generic GitOps spec schema — the typed schema carries the
   * `x-secret` annotations.
   *
   * @example
   * ```typescript
   * import type { ReconcileContext } from "@checkstack/gitops-backend-api";
   *
   * const configSchema = z.object({ token: secret() });
   * async function resolveConfig({ context, value }: { context: ReconcileContext; value: Record<string, unknown> }) {
   *   const { resolved, warnings } = await context.resolveSecretsBySchema({ value, schema: configSchema });
   *   return { resolved, warnings };
   * }
   * ```
   */
  resolveSecretsBySchema: <T>(params: {
    value: T;
    schema: z.ZodTypeAny;
  }) => Promise<{ resolved: T; warnings: string[] }>;

  /**
   * Record a warning on this entity's provenance (shown in the GitOps sync
   * status next to the entity). Use it for something the sync still applied
   * but the author should fix, e.g. a literal secret value in the spec.
   * Optional: contexts outside a real sync (previews, tests) may omit it.
   */
  addWarning?: (message: string) => void;
}

/**
 * A semantic problem a kind finds in a spec that is already schema-valid, for
 * example an unknown health check strategy or a self-referencing dependency.
 */
export interface KindSpecIssue {
  /** Where, relative to `spec` (for example `config.url`). Empty for the whole spec. */
  path?: string;
  /** What is wrong. */
  message: string;
  /** How to fix it. */
  fix?: string;
}

/**
 * Definition for registering a new entity kind.
 * The owning plugin provides the base spec schema and reconciliation logic.
 *
 * `TSpec` is the spec AS AUTHORED: the INPUT type of `specSchema`
 * (`z.input<typeof schema>`). `reconcile` receives the spec exactly as the
 * manifest wrote it, after the registry checked it against `specSchema`, and
 * not transformed (a kind that upgrades old shapes, like `Automation`, must see
 * them). Parse it with your schema when you need defaults applied. The registry
 * erases this generic at its boundary, so a mismatch between `specSchema` and
 * what `reconcile` reads is a compile error in the owning plugin.
 */
export interface EntityKindDefinitionBase<TSpec = unknown> {
  /**
   * The API version this kind belongs to (e.g., "acme.com/v1"). The part before
   * the slash is the kind's namespace: a third-party plugin uses a domain of
   * its own, never `checkstack.dev`.
   */
  apiVersion: string;

  /** The kind name (e.g., "System", "Healthcheck"). Must be unique per apiVersion. */
  kind: string;

  /** Name people read for the kind in the registry UI. */
  label: Text;

  /** One sentence for pickers and the registry overview (defaults to `docs.summary`). */
  description?: Text;

  /** Icon of the kind in the registry UI. */
  icon?: PluginIcon;

  /**
   * Zod schema for validating the `spec` section of descriptors of this kind.
   * Its INPUT type is `TSpec`.
   */
  specSchema: z.ZodType<unknown, TSpec>;

  /**
   * Self-documentation: what the kind is, a complete and a minimal example,
   * references, apply semantics. Shown in the Kind registry, served to AI
   * agents and checked against `specSchema` in the owning plugin's tests.
   * Optional so existing registrations keep working; every shipped kind
   * provides it. Put per-field descriptions on the zod schema with
   * `.describe()`.
   */
  docs?: KindDocsInput;

  /**
   * The access rule that guards READING the object this kind manages (for
   * example `catalogAccess.system.read`), from the owning plugin's `*-common`.
   * The provenance procedures (`gitops.listProvenance`, `getProvenance`, ...)
   * show a row only to a caller who can read the underlying object (its global
   * rule or a team grant). A kind without it fails closed: its provenance is
   * visible only to holders of `gitops.provider.read`. Every shipped kind
   * declares it (`scripts/gitops-kind-docs.test.ts` enforces this).
   */
  readAccess?: AccessRule;

  /**
   * Read-only semantic checks beyond `specSchema` (does the strategy exist, is
   * its config valid). Both a real sync (before `reconcile`) and the manifest
   * validator call it, so they cannot disagree. Return every issue at once; an
   * empty array means valid. Must not write anything.
   *
   * The manifest validator also runs it on a spec the schema REJECTED (so a
   * semantic problem is reported together with the missing fields), so the
   * spec is typed as the unvalidated envelope spec: read only what you narrow
   * (parse the parts you need with a zod schema).
   */
  validate?: (params: {
    entity: EntityEnvelope;
    /** The platform id of the object this manifest already manages, when it does. */
    existingEntityId?: string;
  }) => KindSpecIssue[] | Promise<KindSpecIssue[]>;

  /**
   * Called when an entity of this kind is discovered or updated via GitOps.
   * The entity's spec has passed `specSchema`. `${{ secrets.NAME }}` templates are
   * still in it: resolve them with `context.resolveSecretsBySchema`.
   *
   * Must return the plugin-specific entity ID (e.g., the catalog system UUID).
   * The reconciler engine stores this in provenance for generic frontend lookups.
   */
  reconcile: (params: {
    entity: EntityEnvelope & { spec: TSpec };
    /** The plugin-specific entity ID from a previous reconcile, if this entity was reconciled before. */
    existingEntityId?: string;
    context: ReconcileContext;
  }) => Promise<{ entityId: string }>;
}

/** Deletes the object of a kind (see {@link KindDeletion}). */
export type KindDeleteFn = (params: {
  entityName: string;
  /** The plugin-specific entity ID from provenance, if available. */
  entityId?: string;
  context: ReconcileContext;
}) => Promise<void>;

/**
 * How a kind's object is deleted when its manifest disappears (deletion policy
 * `auto`) or an orphan is confirmed for deletion. Either the kind cannot
 * delete at all, or it names BOTH the delete function and the contract
 * procedure the API deletes the same object with:
 *
 * - `delete` removes the object through the shared write path.
 * - `deleteProcedure` is that API procedure (e.g. `catalogContract.deleteSystem`).
 *   After `delete` succeeds the registry runs the procedure's DECLARED `deletes`
 *   effect (releasing the deleted object's team grants), exactly like
 *   `autoAuthMiddleware` does after the RPC call. Required by type, so a kind
 *   cannot delete without the declared grant release.
 */
export type KindDeletion =
  | { delete?: undefined; deleteProcedure?: undefined }
  | { delete: KindDeleteFn; deleteProcedure: ProcedureWithMeta };

/** A kind definition: its schema, docs, reconcile and (optional) deletion. */
export type EntityKindDefinition<TSpec = unknown> =
  EntityKindDefinitionBase<TSpec> & KindDeletion;

/**
 * Definition for extending an existing entity kind's spec.
 * The extending plugin adds namespaced fields to another kind's spec schema.
 */
export interface EntityKindExtensionDefinition<TExtensionSpec = unknown> {
  /** The API version of the kind being extended. */
  apiVersion: string;

  /** The kind being extended (e.g., "System"). */
  kind: string;

  /**
   * Namespace for this extension's spec fields.
   * The extension's spec is placed under `spec.<namespace>` in the descriptor.
   * Must be unique per kind. Convention: use your plugin ID (e.g., "healthcheck").
   */
  namespace: string;

  /** Zod schema for validating the extension's spec fields. Should be `.optional()`. */
  specSchema: z.ZodType<TExtensionSpec>;

  /** Self-documentation of the extension (summary, example, notes). */
  docs?: KindExtensionDocsInput;

  /**
   * Read-only semantic checks for the extension's spec, called by a real sync
   * and the manifest validator (see {@link EntityKindDefinition.validate}).
   * Like the base kind's, it may run on a spec the schema rejected, so
   * `extensionSpec` is unvalidated: narrow what you read.
   */
  validate?: (params: {
    entity: EntityEnvelope;
    extensionSpec: unknown;
    /** The platform id of the object this manifest already manages, when it does. */
    existingEntityId?: string;
  }) => KindSpecIssue[] | Promise<KindSpecIssue[]>;

  /**
   * Called when an entity with this extension's namespace is reconciled.
   * Only called if the extension's namespace is present in the spec.
   * `extensionSpec` is the namespace's value PARSED with `specSchema` (defaults
   * applied).
   */
  reconcile: (params: {
    entity: EntityEnvelope;
    extensionSpec: TExtensionSpec;
    /** The plugin-specific entity ID returned by the base kind's reconciler. */
    entityId: string;
    context: ReconcileContext;
  }) => Promise<void>;
}

/**
 * Definition for documenting a specific field variant within a kind's spec.
 */
export interface SpecSchemaDocumentation {
  /** Which field this documentation applies to (e.g., "config", "collectors[].config") */
  fieldPath: string;
  /**
   * Optional unique identifier for this variant.
   * Useful when other variants depend on this one being selected.
   */
  variantId?: string;
  /** Human-readable label shown in the dropdown (e.g., "HTTP Strategy") */
  label: Text;
  /** Optional markdown description shown alongside the schema */
  description?: Text;
  /** The Zod schema for this variant */
  schema: z.ZodTypeAny;
  /**
   * If specified, this variant will only be shown if the selected variant
   * in the target fieldPath matches one of the provided variantIds.
   */
  conditions?: Array<{
    fieldPath: string;
    variantIds: string[];
  }>;
}

/**
 * A lazy provider of spec-schema documentation. Invoked by the registry at
 * describe time (when the kind-browser RPC is queried), NOT at registration
 * time — so the returned entries reflect whatever state the provider reads
 * at that moment.
 *
 * Use this when the documentation derives from registries that are populated
 * across plugin lifecycle phases with no guaranteed ordering (e.g. the
 * automation trigger/action registries, whose entries are contributed by
 * other plugins in their `init` / `afterPluginsReady`). A one-shot eager
 * `registerSpecSchemaDocumentation` call would snapshot a half-populated
 * registry; a provider re-reads it every time.
 */
export type SpecSchemaDocumentationProvider = () => Array<
  {
    apiVersion: string;
    kind: string;
  } & SpecSchemaDocumentation
>;

/**
 * What a contributing plugin receives from `env.getExtensionPoint(
 * entityKindExtensionPoint)`. Every method is bound to the calling plugin (the
 * registry groups kinds by the contributor and names it in a duplicate error);
 * the registry implementation behind it is internal to `gitops-backend`.
 *
 * Kind names and extension namespaces are the manifest vocabulary authors write
 * in their git repositories (`kind: System`, `spec.healthchecks`), so they are
 * NOT plugin-qualified; ownership is attributed to the contributor and a
 * collision (two plugins, one kind or namespace, or an extension namespace that
 * shadows a field of the base spec) throws naming both.
 */
export interface GitOpsKindExtensionPoint {
  /**
   * Register a new entity kind (e.g., catalog registers "System"). The
   * registry groups kinds by the registering plugin.
   */
  register<TSpec>(definition: EntityKindDefinition<TSpec>): void;

  /**
   * Extend an existing kind's spec (e.g., healthcheck extends "System"). The
   * extending plugin is credited on the kind's page.
   */
  registerKindExtension<TExtensionSpec>(
    definition: EntityKindExtensionDefinition<TExtensionSpec>,
  ): void;

  /** Register documentation for a specific field variant within a kind's spec. */
  registerSpecSchemaDocumentation(
    params: {
      apiVersion: string;
      kind: string;
    } & SpecSchemaDocumentation,
  ): void;

  /**
   * Register a lazy provider of spec-schema documentation. The provider is
   * invoked each time the kind registry is described, so the entries it
   * returns always reflect the current state of whatever it reads. Prefer
   * this over {@link registerSpecSchemaDocumentation} when the docs derive
   * from registries populated with no guaranteed ordering.
   */
  registerSpecSchemaDocumentationProvider(
    provider: SpecSchemaDocumentationProvider,
  ): void;
}

/**
 * Extension point for entity kinds. Plugins use it from their `init`
 * to register kinds and spec extensions for the GitOps reconciler.
 *
 * @example
 * ```typescript
 * import { entityKindExtensionPoint } from "@checkstack/gitops-backend-api";
 *
 * env.getExtensionPoint(entityKindExtensionPoint).register({
 *   apiVersion: "checkstack.dev/v1",
 *   kind: "System",
 *   label: "System",
 *   description: "A system of the catalog.",
 *   specSchema: z.object({ description: z.string().optional() }),
 *   reconcile: async ({ entity }) => ({ entityId: "..." }),
 * });
 * ```
 */
export const entityKindExtensionPoint =
  createExtensionPoint<GitOpsKindExtensionPoint>({
    plugin: pluginMetadata,
    id: "entityKind",
    contributions: { register: { ids: "given", idAt: "kind" }, registerKindExtension: "call", registerSpecSchemaDocumentation: "call", registerSpecSchemaDocumentationProvider: "call" },
    description:
      "Register a manifest kind (and spec extensions of other kinds) with the GitOps reconciler.",
    since: "1.0.0",
  });
