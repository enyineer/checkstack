import { z } from "zod";
import {
  createOwnedList,
  createOwnedRegistry,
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
  KindDescription,
  KindPlugin,
} from "@checkstack/gitops-common";
import {
  resolveKindDocs,
  resolveKindExtensionDocs,
  type EntityKindDefinition,
  type EntityKindExtensionDefinition,
  type GitOpsKindExtensionPoint,
  type KindDeleteFn,
  type SpecSchemaDocumentation,
  type SpecSchemaDocumentationProvider,
} from "@checkstack/gitops-backend-api";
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

/** The owner an unattributed registration (tests) is filed under. */
const UNOWNED = { pluginId: "unowned" } as const;

/** One registered kind (base definition) and the plugin that contributed it. */
interface KindEntry {
  key: string;
  definition: EntityKindDefinition<unknown>;
  /** Plugin that registered the base kind (for grouping in the registry). */
  plugin: KindPlugin | undefined;
  /** `false` when a third-party plugin registered it (see the reserved namespace). */
  firstParty: boolean | undefined;
}

/** One extension of a kind, which may be contributed before the kind itself. */
interface ExtensionEntry {
  key: string;
  definition: EntityKindExtensionDefinition<unknown>;
  /** Plugin that contributed the extension namespace. */
  plugin: KindPlugin | undefined;
  /** `false` when a third-party plugin contributed it. */
  firstParty: boolean | undefined;
}

/** One spec-schema documentation entry attached to a kind. */
interface DocumentationEntry {
  key: string;
  doc: SpecSchemaDocumentation;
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

function ownerOf(pluginMetadata: PluginMetadata | undefined): {
  pluginId: string;
} {
  return pluginMetadata ? { pluginId: pluginMetadata.pluginId } : UNOWNED;
}

/**
 * A name reduced to what a reader sees: case, separators and spacing dropped,
 * so `Health-Check` impersonating `healthcheck` is the same name.
 */
function lookalike({ name }: { name: string }): string {
  return name.toLowerCase().replaceAll(/[^a-z0-9]/g, "");
}

/**
 * Whether a plugin namespaces its own extension: its plugin id, or the id plus
 * a hyphenated suffix (`acme-pagerduty`, `acme-pagerduty-routing`).
 */
function isOwnNamespace({
  namespace,
  pluginId,
}: {
  namespace: string;
  pluginId: string;
}): boolean {
  return namespace === pluginId || namespace.startsWith(`${pluginId}-`);
}

/** A registration the host removed because a first-party plugin claimed the name. */
export interface DisplacedRegistration {
  what: "kind" | "extension";
  name: string;
  /** The third-party plugin that held it. */
  pluginId: string;
  /** The first-party plugin that claimed it. */
  displacedBy: string;
}

/** Composite key for looking up kinds by apiVersion + kind. */
function kindKey(params: { apiVersion: string; kind: string }): string {
  // Normalize the alias so a kind registered as `checkstack.io/v1` answers a
  // manifest that still says `checkstack.io/v1alpha1` (same registry entry).
  return `${normalizeApiVersion(params.apiVersion)}::${params.kind}`;
}

/** Build the full description of one registered kind. */
function describeRegisteredKind({
  entry,
  extensions: registeredExtensions,
  documentation,
  providedDocs,
  getMergedSpecSchema,
}: {
  entry: KindEntry;
  extensions: ExtensionEntry[];
  documentation: SpecSchemaDocumentation[];
  providedDocs: SpecSchemaDocumentation[];
  getMergedSpecSchema: (params: {
    apiVersion: string;
    kind: string;
  }) => z.ZodType<unknown>;
}): KindDescription {
  const { definition } = entry;
  const metadataSchema = toJsonSchema(entityMetadataSchema);
  const specSchema = toJsonSchema(definition.specSchema as z.ZodTypeAny);
  const mergedSpecSchema =
    registeredExtensions.length === 0
      ? specSchema
      : toJsonSchema(getMergedSpecSchema(definition) as z.ZodTypeAny);

  const extensions = registeredExtensions.map(
    ({ definition: ext, plugin }) => ({
      namespace: ext.namespace,
      plugin,
      specSchema: toJsonSchema(ext.specSchema as z.ZodTypeAny),
      docs: ext.docs === undefined ? undefined : resolveKindExtensionDocs({ docs: ext.docs }),
    }),
  );

  const specSchemaDocumentation = [...documentation, ...providedDocs].map(
    (doc) => ({
      fieldPath: doc.fieldPath,
      variantId: doc.variantId,
      label: resolveText(doc.label),
      description: resolveOptionalText(doc.description),
      specSchema: toJsonSchema(doc.schema),
      conditions: doc.conditions,
    }),
  );

  const docs =
    definition.docs === undefined ? undefined : resolveKindDocs({ docs: definition.docs });
  const label = resolveOptionalText(definition.label);
  return {
    apiVersion: definition.apiVersion,
    kind: definition.kind,
    ...(label === undefined ? {} : { label }),
    ...(definition.icon === undefined ? {} : { icon: definition.icon }),
    plugin: entry.plugin,
    documented: docs !== undefined,
    docs,
    metadataSchema,
    specSchema,
    mergedSpecSchema,
    documentSchema: buildDocumentSchema({
      apiVersion: definition.apiVersion,
      kind: definition.kind,
      summary: docs?.summary,
      metadataSchema,
      mergedSpecSchema,
      docs,
    }),
    schemaPath: gitopsKindSchemaPath({ kind: definition.kind }),
    extensions,
    specSchemaDocumentation,
  };
}

/**
 * Creates a new Entity Kind Registry.
 * This is the backing implementation for the `entityKindExtensionPoint`.
 *
 * Every contribution is owner-tracked (so a plugin's kinds, extensions and
 * documentation leave on uninstall) and a duplicate throws naming both plugins.
 * Kind names, extension namespaces and the apiVersion are persisted in
 * manifests unqualified, so the registries use the `"global"` id mode.
 */
export function createEntityKindRegistry() {
  // Manifests spell kinds as `apiVersion` + `kind` (the authored vocabulary of
  // users' git repositories), never plugin-prefixed: ownership is attributed
  // and a collision throws naming both plugins (see GitOpsKindExtensionPoint).
  const kindEntries = createOwnedRegistry<KindEntry>({
    name: "gitops.entityKind",
    idMode: "global", notNamespaced: "manifests name kinds by apiVersion and kind",
    idOf: (entry) => entry.key,
  });
  /** Third-party registrations a first-party plugin took the name of. */
  const displaced: DisplacedRegistration[] = [];
  const extensionEntries = createOwnedRegistry<ExtensionEntry>({
    name: "gitops.entityKindExtension",
    idMode: "global", notNamespaced: "manifests name kinds by apiVersion and kind",
    idOf: (entry) => `${entry.key}::${entry.definition.namespace}`,
  });
  const documentationEntries = createOwnedList<DocumentationEntry>({
    name: "gitops.specSchemaDocumentation",
  });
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
  const docProviders = createOwnedList<SpecSchemaDocumentationProvider>({
    name: "gitops.specSchemaDocumentationProvider",
  });

  /**
   * Collect lazy-provider docs once per describe, grouped by kind key. Each
   * provider re-reads its source, so this reflects the current registry state
   * (order-independent).
   */
  const collectProvidedDocs = (): Map<string, SpecSchemaDocumentation[]> => {
    const byKey = new Map<string, SpecSchemaDocumentation[]>();
    for (const provider of docProviders.list()) {
      for (const entry of provider()) {
        const key = kindKey(entry);
        const list = byKey.get(key) ?? [];
        list.push(entry);
        byKey.set(key, list);
      }
    }
    return byKey;
  };

  const extensionsOf = (key: string): ExtensionEntry[] =>
    extensionEntries.list().filter((entry) => entry.key === key);

  const describeEntry = ({
    entry,
    providedDocsByKey,
  }: {
    entry: KindEntry;
    providedDocsByKey: Map<string, SpecSchemaDocumentation[]>;
  }): KindDescription =>
    describeRegisteredKind({
      entry,
      extensions: extensionsOf(entry.key),
      documentation: documentationEntries
        .list()
        .filter((doc) => doc.key === entry.key)
        .map((doc) => doc.doc),
      providedDocs: providedDocsByKey.get(entry.key) ?? [],
      getMergedSpecSchema: (params) => registry.getMergedSpecSchema(params),
    });

  const registry: {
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
    /** Attach spec-schema documentation to a kind (owned by the contributor). */
    registerSpecSchemaDocumentation(
      params: Parameters<GitOpsKindExtensionPoint["registerSpecSchemaDocumentation"]>[0],
      pluginMetadata?: PluginMetadata,
    ): void;
    /** Contribute a lazy documentation provider (owned by the contributor). */
    registerSpecSchemaDocumentationProvider(
      provider: SpecSchemaDocumentationProvider,
      pluginMetadata?: PluginMetadata,
    ): void;
    /** Third-party registrations removed because a first-party plugin claimed the name. */
    displacedRegistrations: () => DisplacedRegistration[];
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
      const wanted = lookalike({ name: definition.kind });
      if (pluginMetadata?.firstParty === false) {
        // Reserved: a third-party plugin never registers a kind that is, or
        // reads as, one a first-party plugin registered.
        const taken = kindEntries
          .list()
          .find(
            (entry) =>
              entry.firstParty !== false &&
              lookalike({ name: entry.definition.kind }) === wanted,
          );
        if (taken) {
          throw new Error(
            `gitops.entityKind "${definition.kind}": plugin '${pluginMetadata.pluginId}' is a third-party plugin and cannot register a kind named like the first-party kind "${taken.definition.kind}" ` +
              `(registered by plugin '${taken.plugin?.id ?? "unowned"}'). Kind names of first-party plugins are reserved: extend that kind with a kind extension, or pick another name.`,
          );
        }
      } else {
        // A first-party plugin always wins its name: a third-party registration
        // that took it earlier (load order is arbitrary) is removed.
        for (const entry of kindEntries.list()) {
          if (
            entry.firstParty === false &&
            lookalike({ name: entry.definition.kind }) === wanted
          ) {
            kindEntries.unregister({ id: entry.key });
            displaced.push({
              what: "kind",
              name: entry.definition.kind,
              pluginId: entry.plugin?.id ?? "unowned",
              displacedBy: pluginMetadata?.pluginId ?? "unowned",
            });
          }
        }
        // A third-party extension whose namespace is now a field of the
        // kind's own spec would shadow it.
        const spec = definition.specSchema;
        if (spec instanceof z.ZodObject) {
          for (const entry of extensionsOf(key)) {
            if (entry.firstParty === false && entry.definition.namespace in spec.shape) {
              extensionEntries.unregister({
                id: `${entry.key}::${entry.definition.namespace}`,
              });
              displaced.push({
                what: "extension",
                name: entry.definition.namespace,
                pluginId: entry.plugin?.id ?? "unowned",
                displacedBy: pluginMetadata?.pluginId ?? "unowned",
              });
            }
          }
        }
      }
      kindEntries.register({
        owner: ownerOf(pluginMetadata),
        definition: {
          key,
          definition: eraseKindDefinition(definition, {
            getGrantReleaser: () => grantReleaser,
          }),
          plugin: toKindPlugin(pluginMetadata),
          firstParty: pluginMetadata?.firstParty,
        },
      });
    },

    registerKindExtension<TExtensionSpec>(
      definition: EntityKindExtensionDefinition<TExtensionSpec>,
      pluginMetadata?: PluginMetadata,
    ) {
      const key = kindKey(definition);
      const namespace = definition.namespace;
      if (pluginMetadata?.firstParty === false) {
        const pluginId = pluginMetadata.pluginId;
        // A third-party extension lives in the plugin's own namespace.
        if (!isOwnNamespace({ namespace, pluginId })) {
          throw new Error(
            `gitops.entityKindExtension "${namespace}" on kind "${definition.kind}": plugin '${pluginId}' is a third-party plugin, so its extension namespace must be its plugin id or start with "${pluginId}-".`,
          );
        }
        const wanted = lookalike({ name: namespace });
        const taken = extensionEntries
          .list()
          .find(
            (entry) =>
              entry.firstParty !== false &&
              lookalike({ name: entry.definition.namespace }) === wanted,
          );
        if (taken) {
          throw new Error(
            `gitops.entityKindExtension "${namespace}" on kind "${definition.kind}": plugin '${pluginId}' is a third-party plugin and cannot use a namespace named like the first-party namespace "${taken.definition.namespace}" (plugin '${taken.plugin?.id ?? "unowned"}').`,
          );
        }
        const base = kindEntries.get(key)?.definition.specSchema;
        if (base instanceof z.ZodObject && namespace in base.shape) {
          throw new Error(
            `gitops.entityKindExtension "${namespace}" on kind "${definition.kind}": plugin '${pluginId}' cannot use a namespace that is already a field of the kind's own spec.`,
          );
        }
      } else {
        const id = `${key}::${namespace}`;
        const held = extensionEntries.get(id);
        if (held && held.firstParty === false) {
          extensionEntries.unregister({ id });
          displaced.push({
            what: "extension",
            name: namespace,
            pluginId: held.plugin?.id ?? "unowned",
            displacedBy: pluginMetadata?.pluginId ?? "unowned",
          });
        }
      }
      // An extension may be registered before the kind itself: the kind might
      // be registered by a plugin that loads later.
      extensionEntries.register({
        owner: ownerOf(pluginMetadata),
        definition: {
          key,
          definition: eraseKindExtension(definition),
          plugin: toKindPlugin(pluginMetadata),
          firstParty: pluginMetadata?.firstParty,
        },
      });
    },

    registerSpecSchemaDocumentation(params, pluginMetadata) {
      // Docs may be registered before the kind itself.
      documentationEntries.add({
        owner: ownerOf(pluginMetadata),
        item: {
          key: kindKey(params),
          doc: {
            fieldPath: params.fieldPath,
            variantId: params.variantId,
            label: params.label,
            description: params.description,
            schema: params.schema,
            conditions: params.conditions,
          },
        },
      });
    },

    registerSpecSchemaDocumentationProvider(provider, pluginMetadata) {
      docProviders.add({ owner: ownerOf(pluginMetadata), item: provider });
    },

    getKind(params) {
      return kindEntries.get(kindKey(params))?.definition;
    },

    getExtensions(params) {
      return extensionsOf(kindKey(params)).map((entry) => entry.definition);
    },

    getMergedSpecSchema(params) {
      const key = kindKey(params);
      const entry = kindEntries.get(key);
      if (!entry) {
        throw new Error(
          `Cannot build merged schema: kind "${params.kind}" (${params.apiVersion}) has no base definition`,
        );
      }
      const extensions = extensionsOf(key);

      // Start with the base spec schema (kinds with extensions use an object
      // schema; the extensions merge in under their namespace keys).
      const base = entry.definition.specSchema;
      if (extensions.length === 0) return base;
      if (!(base instanceof z.ZodObject)) {
        throw new TypeError(
          `Cannot build merged schema: kind "${params.kind}" (${params.apiVersion}) has a non-object spec schema`,
        );
      }
      for (const { definition: ext, plugin } of extensions) {
        // `extend` would silently REPLACE a base field with the extension's
        // schema: a contributor must never shadow the owner's own field.
        if (ext.namespace in base.shape) {
          throw new Error(
            `gitops.entityKindExtension "${ext.namespace}" on kind "${params.kind}": plugin '${plugin?.id ?? "unowned"}' ` +
              `cannot use a namespace that is already a field of the kind's own spec (owned by plugin '${entry.plugin?.id ?? "unowned"}').`,
          );
        }
      }
      const extensionShape: z.ZodRawShape = Object.fromEntries(
        extensions.map(({ definition: ext }) => [ext.namespace, ext.specSchema]),
      );
      return base.extend(extensionShape);
    },

    displacedRegistrations() {
      return [...displaced];
    },

    bindGrantReleaser(releaser) {
      grantReleaser = releaser;
    },

    getKinds() {
      return kindEntries.list().map((entry) => entry.definition);
    },

    describeKinds() {
      const providedDocsByKey = collectProvidedDocs();
      return kindEntries
        .list()
        .map((entry) => describeEntry({ entry, providedDocsByKey }));
    },

    describeKind({ kind, apiVersion }) {
      const providedDocsByKey = collectProvidedDocs();
      const wanted =
        apiVersion === undefined ? undefined : normalizeApiVersion(apiVersion);
      for (const entry of kindEntries.list()) {
        const { definition } = entry;
        if (definition.kind !== kind) continue;
        if (
          wanted !== undefined &&
          normalizeApiVersion(definition.apiVersion) !== wanted
        ) {
          continue;
        }
        return describeEntry({ entry, providedDocsByKey });
      }
      return;
    },
  };

  return registry;
}

export type InternalEntityKindRegistry = ReturnType<
  typeof createEntityKindRegistry
>;
