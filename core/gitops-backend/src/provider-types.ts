import type { FormDefinition } from "@checkstack/common";
import type { ConfigRegistryValidator } from "@checkstack/backend-api";
import {
  deriveSourceUrl,
  githubProviderForm,
  gitlabProviderForm,
  gitopsProviderTypeRegistry,
  type ProviderTypeInfo,
} from "@checkstack/gitops-common";
import type { z } from "zod";
import type { Scraper, ScraperOptions } from "./scrapers/types";
import { githubScraper } from "./scrapers/github-scraper";
import { gitlabScraper } from "./scrapers/gitlab-scraper";

/**
 * The input of a provider type's `preview`: the same resolved runtime config a
 * sync run gets, plus the entity names this provider already manages, so the
 * type can compute a create / update / orphan plan without writing anything.
 */
export interface GitOpsProviderPreviewArgs extends ScraperOptions {
  /** Entity names (folded) this provider already owns, from its provenance. */
  managedEntityNames: readonly string[];
}

/**
 * A repository provider type: how to read manifest files from one kind of
 * Git host. Contributed through `gitopsProviderTypeExtensionPoint`; GitHub and
 * GitLab are built in.
 */
export interface GitOpsProviderType {
  /** Stable id stored on every provider row, e.g. `github`. */
  id: string;
  /** Name people read, e.g. `GitHub`. */
  label: string;
  description?: string;
  /**
   * The config form. Its parsed value must carry the stored provider fields
   * (`target`, `pathPattern`, `syncInterval`, `deletionPolicy`, optional
   * `baseUrl` and `authToken`): build it with `gitProviderConfigForm`.
   */
  configForm: FormDefinition;
  /**
   * Config field names that hold a SECRET and must be encrypted at rest. The
   * `authToken` column is the shared secret; a type with another secret field
   * names it here so the platform encrypts it in the provider's JSON config
   * (plan v2, decision 3), rather than special-casing one field name.
   */
  secretFields?: readonly string[];
  /** Reads the manifest files. */
  scraper: Scraper;
  /**
   * An optional dry run (plan v2): read the source and return a readable,
   * type-specific plan of what a sync would create, update and orphan, without
   * writing anything. `gitops.previewProviderSync` runs it with the same
   * runtime config (and decrypted secrets) a real sync uses, so a preview never
   * needs a secret to leave the GitOps plugin.
   */
  preview?: (args: GitOpsProviderPreviewArgs) => Promise<Record<string, unknown>>;
  /**
   * Link to a file in the host's web UI, shown next to synced entities. The
   * provider's `target` and its non-secret JSON `config` are passed so a type
   * whose host is not derivable from `repository` (for example a Backstage
   * catalog) can build the deep link from its configured base URL.
   */
  sourceUrl?: (args: {
    baseUrl: string | null;
    target: string;
    config: Record<string, unknown>;
    repository: string;
    filePath: string;
  }) => string | null;
}

export interface GitOpsProviderTypeRegistry {
  register(type: GitOpsProviderType): void;
  get(id: string): GitOpsProviderType | undefined;
  list(): GitOpsProviderType[];
}

export function createProviderTypeRegistry(): GitOpsProviderTypeRegistry {
  const types = new Map<string, GitOpsProviderType>();
  return {
    register(type) {
      if (types.has(type.id)) {
        throw new Error(`GitOps provider type "${type.id}" is already registered.`);
      }
      types.set(type.id, type);
    },
    get: (id) => types.get(id),
    list: () => [...types.values()],
  };
}

/** The built-in GitHub and GitLab provider types. */
export const BUILTIN_PROVIDER_TYPES: readonly GitOpsProviderType[] = [
  {
    id: "github",
    label: "GitHub",
    description: "github.com or GitHub Enterprise Server.",
    configForm: githubProviderForm,
    scraper: githubScraper,
    sourceUrl: (args) => deriveSourceUrl({ providerType: "github", ...args }),
  },
  {
    id: "gitlab",
    label: "GitLab",
    description: "gitlab.com or self-managed GitLab.",
    configForm: gitlabProviderForm,
    scraper: gitlabScraper,
    sourceUrl: (args) => deriveSourceUrl({ providerType: "gitlab", ...args }),
  },
];

/** A registry with the built-in types registered. */
export function createDefaultProviderTypeRegistry(): GitOpsProviderTypeRegistry {
  const registry = createProviderTypeRegistry();
  for (const type of BUILTIN_PROVIDER_TYPES) registry.register(type);
  return registry;
}

/** `listProviderTypes`: every type with its config form as JSON Schema. */
export function describeProviderTypes(registry: GitOpsProviderTypeRegistry): ProviderTypeInfo[] {
  return registry
    .list()
    .map((type) => ({
      id: type.id,
      label: type.label,
      ...(type.description === undefined ? {} : { description: type.description }),
      configSchema: type.configForm.toJsonSchema(),
    }))
    .toSorted((a, b) => a.label.localeCompare(b.label));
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
