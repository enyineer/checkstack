import { z } from "zod";
import {
  releaseDeletedGrants,
  toJsonSchema,
  type AuthService,
} from "@checkstack/backend-api";
import {
  resolveOptionalText,
  resolveText,
  type PluginMetadata,
  type ProcedureWithMeta,
} from "@checkstack/common";
import type {
  EntityKindDefinition,
  EntityKindExtensionDefinition,
  EntityKindRegistry,
  KindDeleteFn,
  KindDescription,
  KindPlugin,
  SpecSchemaDocumentation,
  SpecSchemaDocumentationProvider,
} from "@checkstack/gitops-common";
import {
  entityMetadataSchema,
  gitopsKindSchemaPath,
  normalizeApiVersion,
} from "@checkstack/gitops-common";
import { buildDocumentSchema } from "./kind-schemas";

/**
 * Narrow an authored spec to the kind's spec type: true when `specSchema`
 * accepts it. Its INPUT type is the authored shape, so a value the schema
 * accepts IS a `TSpec`; nothing is transformed (see
 * {@link EntityKindDefinition}).
 */
function conformsToSpec<TSpec>(
  schema: z.ZodType<unknown, TSpec>,
  value: unknown,
): value is TSpec {
  return schema.safeParse(value).success;
}

/**
 * Erase a kind's spec type for the registry. The ONLY place a kind definition
 * loses its generic: `reconcile` gets the authored spec once `specSchema` has
 * accepted it (the sync already validated the merged schema, so this never
 * rejects a spec the sync accepted).
 */
export function eraseKindDefinition<TSpec>(
  definition: EntityKindDefinition<TSpec>,
  {
    getGrantReleaser,
  }: {
    /** See {@link createEntityKindRegistry}. */
    getGrantReleaser?: () => GrantReleaser | undefined;
  } = {},
): EntityKindDefinition<unknown> {
  const {
    reconcile,
    delete: deleteObject,
    deleteProcedure,
    ...rest
  } = definition;
  const base: EntityKindDefinition<unknown> = {
    ...rest,
    reconcile: async ({ entity, ...params }) => {
      const { spec } = entity;
      if (!conformsToSpec(definition.specSchema, spec)) {
        throw new Error(
          `Spec of ${definition.kind} "${entity.metadata.name}" does not match its schema`,
        );
      }
      return reconcile({ ...params, entity: { ...entity, spec } });
    },
  };
  if (!deleteObject || !deleteProcedure) return base;
  return {
    ...base,
    deleteProcedure,
    delete: withDeclaredGrantRelease({
      deleteObject,
      procedure: deleteProcedure,
      getGrantReleaser: getGrantReleaser ?? noGrantReleaser,
    }),
  };
}

/** What a kind deletion needs to release the deleted object's team grants. */
export type GrantReleaser = Pick<AuthService, "deleteObjectRelations">;

/** No releaser bound (a registry outside the backend, e.g. in tests). */
const noGrantReleaser = (): GrantReleaser | undefined => {
  return;
};

/**
 * Wrap a kind's delete so the declared `deletes` effect of its API delete
 * procedure runs after it, exactly like `autoAuthMiddleware` after the RPC
 * call: the deleted object's team grants are released. Fails CLOSED before
 * deleting anything when the procedure declares grants to release but no
 * releaser is bound (the object would otherwise leave its grants behind).
 */
export function withDeclaredGrantRelease({
  deleteObject,
  procedure,
  getGrantReleaser,
}: {
  deleteObject: KindDeleteFn;
  procedure: ProcedureWithMeta;
  getGrantReleaser: () => GrantReleaser | undefined;
}): KindDeleteFn {
  const deletes = procedure["~orpc"].meta.deletes;
  return async (params) => {
    if (!deletes) {
      await deleteObject(params);
      return;
    }
    const auth = getGrantReleaser();
    if (!auth) {
      throw new Error(
        "GitOps cannot delete the object yet: team grant release is not bound (the backend is still starting).",
      );
    }
    await deleteObject(params);
    if (!params.entityId) return;
    const id = params.entityId;
    await releaseDeletedGrants({
      deletes,
      // The shapes the RPC call has: the id at the declared input path, or a
      // per-id `deleted` result under the declared output key.
      input:
        deletes.idParam === undefined
          ? {}
          : nestAt({ path: deletes.idParam, value: id }),
      output:
        deletes.resultsKey === undefined
          ? {}
          : nestAt({
              path: deletes.resultsKey,
              value: [{ id, status: "deleted" }],
            }),
      auth,
      logger: params.context.logger,
    });
  };
}

/** `{ a: { b: value } }` for the path `a.b`. */
function nestAt({ path, value }: { path: string; value: unknown }): unknown {
  let result: unknown = value;
  for (const segment of path.split(".").toReversed()) {
    result = { [segment]: result };
  }
  return result;
}

/**
 * Erase an extension's spec type for the registry: `reconcile` gets the
 * namespace's value parsed with the extension's own `specSchema`.
 */
export function eraseKindExtension<TExtensionSpec>(
  definition: EntityKindExtensionDefinition<TExtensionSpec>,
): EntityKindExtensionDefinition<unknown> {
  const { reconcile, ...rest } = definition;
  return {
    ...rest,
    reconcile: async ({ extensionSpec, ...params }) =>
      reconcile({
        ...params,
        extensionSpec: definition.specSchema.parse(extensionSpec),
      }),
  };
}

/** Internal storage for a registered kind with its extensions. */
interface RegisteredKind {
  definition: EntityKindDefinition<unknown> | undefined;
  /** Plugin that registered the base kind (for grouping in the registry). */
  plugin: KindPlugin | undefined;
  extensions: Map<string, EntityKindExtensionDefinition<unknown>>;
  /** Plugin that contributed each extension namespace. */
  extensionPlugins: Map<string, KindPlugin>;
  specSchemaDocumentation: SpecSchemaDocumentation[];
}

function toKindPlugin(
  pluginMetadata: PluginMetadata | undefined,
): KindPlugin | undefined {
  if (!pluginMetadata) return undefined;
  return {
    id: pluginMetadata.pluginId,
    title: pluginMetadata.title ?? pluginMetadata.pluginId,
  };
}

function emptyRegisteredKind(): RegisteredKind {
  return {
    definition: undefined,
    plugin: undefined,
    extensions: new Map(),
    extensionPlugins: new Map(),
    specSchemaDocumentation: [],
  };
}

/** Composite key for looking up kinds by apiVersion + kind. */
function kindKey(params: { apiVersion: string; kind: string }): string {
  // Normalize the alias so a kind registered as `checkstack.io/v1` answers a
  // manifest that still says `checkstack.io/v1alpha1` (same registry entry).
  return `${normalizeApiVersion(params.apiVersion)}::${params.kind}`;
}

/** Build the full description of one registered kind. */
function describeRegisteredKind({
  registered,
  definition,
  providedDocs,
  getMergedSpecSchema,
}: {
  registered: RegisteredKind;
  definition: EntityKindDefinition<unknown>;
  providedDocs: SpecSchemaDocumentation[];
  getMergedSpecSchema: (params: {
    apiVersion: string;
    kind: string;
  }) => z.ZodType<unknown>;
}): KindDescription {
  const metadataSchema = toJsonSchema(entityMetadataSchema);
  const specSchema = toJsonSchema(definition.specSchema as z.ZodTypeAny);
  const mergedSpecSchema =
    registered.extensions.size === 0
      ? specSchema
      : toJsonSchema(getMergedSpecSchema(definition) as z.ZodTypeAny);

  const extensions = [...registered.extensions.entries()].map(
    ([namespace, ext]) => ({
      namespace,
      plugin: registered.extensionPlugins.get(namespace),
      specSchema: toJsonSchema(ext.specSchema as z.ZodTypeAny),
      docs: ext.docs,
    }),
  );

  const specSchemaDocumentation = [
    ...registered.specSchemaDocumentation,
    ...providedDocs,
  ].map((doc) => ({
    fieldPath: doc.fieldPath,
    variantId: doc.variantId,
    label: resolveText(doc.label),
    description: resolveOptionalText(doc.description),
    specSchema: toJsonSchema(doc.schema),
    conditions: doc.conditions,
  }));

  return {
    apiVersion: definition.apiVersion,
    kind: definition.kind,
    plugin: registered.plugin,
    documented: definition.docs !== undefined,
    docs: definition.docs,
    metadataSchema,
    specSchema,
    mergedSpecSchema,
    documentSchema: buildDocumentSchema({
      apiVersion: definition.apiVersion,
      kind: definition.kind,
      summary: definition.docs?.summary,
      metadataSchema,
      mergedSpecSchema,
      docs: definition.docs,
    }),
    schemaPath: gitopsKindSchemaPath({ kind: definition.kind }),
    extensions,
    specSchemaDocumentation,
  };
}

/**
 * Creates a new Entity Kind Registry.
 * This is the backing implementation for the `entityKindExtensionPoint`.
 */
export function createEntityKindRegistry() {
  const kinds = new Map<string, RegisteredKind>();
  /**
   * Releases a deleted object's team grants (the auth service), bound in the
   * gitops backend's `init` (kinds register before it). See
   * {@link withDeclaredGrantRelease}.
   */
  let grantReleaser: GrantReleaser | undefined;
  /**
   * Lazy documentation providers, invoked on every `describeKinds()` so the
   * docs they return reflect the current state of whatever they read (e.g.
   * the automation trigger/action registries, populated across plugins with
   * no guaranteed ordering).
   */
  const docProviders: SpecSchemaDocumentationProvider[] = [];

  /**
   * Collect lazy-provider docs once per describe, grouped by kind key. Each
   * provider re-reads its source, so this reflects the current registry state
   * (order-independent).
   */
  const collectProvidedDocs = (): Map<string, SpecSchemaDocumentation[]> => {
    const byKey = new Map<string, SpecSchemaDocumentation[]>();
    for (const provider of docProviders) {
      for (const entry of provider()) {
        const key = kindKey(entry);
        const list = byKey.get(key) ?? [];
        list.push(entry);
        byKey.set(key, list);
      }
    }
    return byKey;
  };

  const describeKey = ({
    key,
    providedDocsByKey,
  }: {
    key: string;
    providedDocsByKey: Map<string, SpecSchemaDocumentation[]>;
  }): KindDescription | undefined => {
    const registered = kinds.get(key);
    if (!registered?.definition) return undefined;
    return describeRegisteredKind({
      registered,
      definition: registered.definition,
      providedDocs: providedDocsByKey.get(key) ?? [],
      getMergedSpecSchema: (params) => registry.getMergedSpecSchema(params),
    });
  };

  const registry: Omit<
    EntityKindRegistry,
    "registerKind" | "registerKindExtension"
  > & {
    /** Register a kind; the owning plugin groups it on the kind's page. */
    register<TSpec>(
      definition: EntityKindDefinition<TSpec>,
      pluginMetadata?: PluginMetadata,
    ): void;
    /** Extend a kind; the extending plugin is credited on the kind's page. */
    registerKindExtension<TExtensionSpec>(
      definition: EntityKindExtensionDefinition<TExtensionSpec>,
      pluginMetadata?: PluginMetadata,
    ): void;
    /** Get a registered kind definition. */
    getKind: (params: {
      apiVersion: string;
      kind: string;
    }) => EntityKindDefinition<unknown> | undefined;
    /** Get all extensions for a kind. */
    getExtensions: (params: {
      apiVersion: string;
      kind: string;
    }) => EntityKindExtensionDefinition<unknown>[];
    /** Get the merged spec schema (base + all extensions). */
    getMergedSpecSchema: (params: {
      apiVersion: string;
      kind: string;
    }) => z.ZodType<unknown>;
    /** List all registered kinds. */
    getKinds: () => EntityKindDefinition<unknown>[];
    /** Bind the auth service kind deletions release team grants with. */
    bindGrantReleaser: (releaser: GrantReleaser) => void;
    /** Describe all registered kinds with docs and JSON Schema representations. */
    describeKinds: () => KindDescription[];
    /** Describe one registered kind; `undefined` when it is not registered. */
    describeKind: (params: {
      kind: string;
      apiVersion?: string;
    }) => KindDescription | undefined;
  } = {
    register<TSpec>(
      definition: EntityKindDefinition<TSpec>,
      pluginMetadata?: PluginMetadata,
    ) {
      const key = kindKey(definition);
      const existing = kinds.get(key);

      if (existing?.definition) {
        throw new Error(
          `Entity kind "${definition.kind}" (${definition.apiVersion}) is already registered`,
        );
      }

      const erased = eraseKindDefinition(definition, {
        getGrantReleaser: () => grantReleaser,
      });
      if (existing) {
        // Extensions were registered before the kind — attach the definition
        existing.definition = erased;
        existing.plugin = toKindPlugin(pluginMetadata);
      } else {
        kinds.set(key, {
          ...emptyRegisteredKind(),
          definition: erased,
          plugin: toKindPlugin(pluginMetadata),
        });
      }
    },

    registerKindExtension<TExtensionSpec>(
      definition: EntityKindExtensionDefinition<TExtensionSpec>,
      pluginMetadata?: PluginMetadata,
    ) {
      const key = kindKey(definition);
      const registered = kinds.get(key);
      const extensionPlugin = toKindPlugin(pluginMetadata);
      const erased = eraseKindExtension(definition);

      if (!registered) {
        // Allow registering extensions before the kind itself.
        // The kind might be registered by a plugin that loads later.
        const placeholder = emptyRegisteredKind();
        placeholder.extensions.set(definition.namespace, erased);
        if (extensionPlugin) {
          placeholder.extensionPlugins.set(definition.namespace, extensionPlugin);
        }
        kinds.set(key, placeholder);
        return;
      }

      if (registered.extensions.has(definition.namespace)) {
        throw new Error(
          `Extension namespace "${definition.namespace}" for kind "${definition.kind}" (${definition.apiVersion}) is already registered`,
        );
      }

      registered.extensions.set(definition.namespace, erased);
      if (extensionPlugin) {
        registered.extensionPlugins.set(definition.namespace, extensionPlugin);
      }
    },

    registerSpecSchemaDocumentation(params) {
      const key = kindKey(params);
      let registered = kinds.get(key);

      if (!registered) {
        // Allow registering docs before the kind itself
        registered = emptyRegisteredKind();
        kinds.set(key, registered);
      }

      registered.specSchemaDocumentation.push({
        fieldPath: params.fieldPath,
        variantId: params.variantId,
        label: params.label,
        description: params.description,
        schema: params.schema,
        conditions: params.conditions,
      });
    },

    registerSpecSchemaDocumentationProvider(provider) {
      docProviders.push(provider);
    },

    getKind(params) {
      return kinds.get(kindKey(params))?.definition;
    },

    getExtensions(params) {
      const registered = kinds.get(kindKey(params));
      if (!registered) return [];
      return [...registered.extensions.values()];
    },

    getMergedSpecSchema(params) {
      const registered = kinds.get(kindKey(params));
      if (!registered?.definition) {
        throw new Error(
          `Cannot build merged schema: kind "${params.kind}" (${params.apiVersion}) has no base definition`,
        );
      }

      // Start with the base spec schema (kinds with extensions use an object
      // schema; the extensions merge in under their namespace keys).
      const base = registered.definition.specSchema;
      if (registered.extensions.size === 0) return base;
      if (!(base instanceof z.ZodObject)) {
        throw new TypeError(
          `Cannot build merged schema: kind "${params.kind}" (${params.apiVersion}) has a non-object spec schema`,
        );
      }
      const extensionShape: z.ZodRawShape = Object.fromEntries(
        [...registered.extensions].map(([namespace, ext]) => [
          namespace,
          ext.specSchema,
        ]),
      );
      return base.extend(extensionShape);
    },

    bindGrantReleaser(releaser) {
      grantReleaser = releaser;
    },

    getKinds() {
      return [...kinds.values()]
        .map((r) => r.definition)
        .filter((d): d is EntityKindDefinition<unknown> => d !== undefined);
    },

    describeKinds() {
      const providedDocsByKey = collectProvidedDocs();
      const result: KindDescription[] = [];
      for (const key of kinds.keys()) {
        const described = describeKey({ key, providedDocsByKey });
        if (described) result.push(described);
      }
      return result;
    },

    describeKind({ kind, apiVersion }) {
      const providedDocsByKey = collectProvidedDocs();
      const wanted =
        apiVersion === undefined ? undefined : normalizeApiVersion(apiVersion);
      for (const [key, registered] of kinds.entries()) {
        const definition = registered.definition;
        if (!definition || definition.kind !== kind) continue;
        if (
          wanted !== undefined &&
          normalizeApiVersion(definition.apiVersion) !== wanted
        ) {
          continue;
        }
        return describeKey({ key, providedDocsByKey });
      }
      return;
    },
  };

  return registry;
}

export type InternalEntityKindRegistry = ReturnType<
  typeof createEntityKindRegistry
>;
