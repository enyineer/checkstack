import {
  createOwnedRegistry,
  type ConfigRegistryValidator,
} from "@checkstack/backend-api";
import {
  compareRegistryEntries,
  qualifyId,
  resolveOptionalText,
  resolveText,
  topLevelSecretFields,
} from "@checkstack/common";
import {
  gitopsProviderTypeRegistry,
  type ProviderTypeInfo,
} from "@checkstack/gitops-common";
import type { GitOpsProviderType } from "@checkstack/gitops-backend-api";
import type { z } from "zod";

/**
 * A provider type as the registry serves it: the contributed definition with
 * its `id` replaced by the QUALIFIED id (`<pluginId>.<id>`) that provider rows
 * store, plus the plugin that contributed it.
 */
export type RegisteredProviderType = GitOpsProviderType & {
  /** The plugin that contributed the type. */
  ownerPluginId: string;
};

export interface GitOpsProviderTypeRegistry {
  /**
   * Register a type for `owner` (the contributing plugin). The stored id is
   * `<owner.pluginId>.<type.id>`; a duplicate throws, naming both plugins.
   */
  register(args: { type: GitOpsProviderType; owner: { pluginId: string } }): void;
  /** Look a type up by its qualified id. */
  get(id: string): RegisteredProviderType | undefined;
  list(): RegisteredProviderType[];
  /** Remove everything a plugin contributed (uninstall). */
  unregisterByOwner(args: { pluginId: string }): string[];
}

export function createProviderTypeRegistry(): GitOpsProviderTypeRegistry {
  // The id is qualified before it reaches the registry ("verify" then only
  // re-checks the prefix), so `get` and `list` serve the stored id.
  const types = createOwnedRegistry<RegisteredProviderType>({
    name: "gitops.providerType",
    idMode: "verify",
  });
  return {
    register({ type, owner }) {
      // A provider row encrypts its secrets by field name: refuse a type whose
      // form holds one deeper, before any row could store it in the clear.
      secretFieldsOf({ type });
      types.register({
        owner,
        definition: {
          ...type,
          id: qualifyId({ pluginId: owner.pluginId, localId: type.id }),
          ownerPluginId: owner.pluginId,
        },
      });
    },
    get: (id) => types.get(id),
    list: () => types.list(),
    unregisterByOwner: ({ pluginId }) => types.unregisterByOwner({ pluginId }),
  };
}

/**
 * The config field names a type stores encrypted: every field its form marks
 * `secret` (the form is the single source, a type never lists them twice). The
 * shared `authToken` column is one of them when the form marks it.
 */
export function secretFieldsOf({
  type,
}: {
  type: Pick<GitOpsProviderType, "configForm"> & { id?: string };
}): string[] {
  return topLevelSecretFields({
    schema: type.configForm.schema,
    label: `GitOps provider type${type.id ? ` "${type.id}"` : ""}`,
  });
}

/** `listProviderTypes`: every type with its config form as JSON Schema. */
export function describeProviderTypes(registry: GitOpsProviderTypeRegistry): ProviderTypeInfo[] {
  return registry
    .list()
    .toSorted(compareRegistryEntries)
    .map((type) => {
      const description = resolveOptionalText(type.description);
      return {
        id: type.id,
        label: resolveText(type.label),
        ...(description === undefined ? {} : { description }),
        ...(type.icon === undefined ? {} : { icon: type.icon }),
        configSchema: type.configForm.toJsonSchema(),
      };
    });
}

/**
 * The AI dry run's validator of `createProvider` / `updateProvider` configs:
 * checks the config against the provider type's own form.
 */
export function createProviderConfigValidator({
  registry,
  providerTypeOf,
}: {
  registry: GitOpsProviderTypeRegistry;
  /** Type id of an existing provider (undefined when it is gone). */
  providerTypeOf: (providerId: string) => Promise<string | undefined>;
}): ConfigRegistryValidator {
  return {
    registry: gitopsProviderTypeRegistry,
    schemaOf: ({ typeId }) => {
      const schema: z.ZodType | undefined = registry.get(typeId)?.configForm.schema;
      return schema;
    },
    typeIds: () => registry.list().map((type) => type.id),
    typeOfObject: ({ objectId }) => providerTypeOf(objectId),
  };
}
