import { pluginMetadata } from "@checkstack/gitops-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type {
  FormDefinition,
  RegistryDefinition,
  Versioned,
} from "@checkstack/common";
import type { Scraper, ScraperOptions } from "./scraper";

/** An object a provider already manages, as a preview compares it. */
export interface GitOpsManagedEntity {
  /** `metadata.name` of its manifest. */
  name: string;
  /** `metadata.title` of its manifest, when it had one: the name people know. */
  title?: string;
  /** Whether the last sync applied exactly this manifest, so a sync would skip it. */
  isUnchanged: (args: { content: string }) => boolean;
}

/**
 * The input of a provider type's `preview`: the same resolved runtime config a
 * sync run gets, plus the objects this provider already manages, so the type
 * can compute a create / update / orphan plan without writing anything.
 */
export interface GitOpsProviderPreviewArgs extends ScraperOptions {
  /** The objects this provider already manages. */
  managedEntities: readonly GitOpsManagedEntity[];
}

/**
 * What a provider type's `preview` returns: a readable, type-specific plan of
 * what a sync would create, update and orphan. It must be a JSON-serializable
 * object (it is served as `gitops.previewProviderSync`'s `plan`); the router
 * round-trips it through JSON and rejects anything that is not a plain object.
 */
export type GitOpsProviderPreviewPlan = object;

/** What a provider type's `sourceUrl` is given about one synced file. */
export interface GitOpsSourceUrlArgs {
  baseUrl: string | null;
  target: string;
  config: Record<string, unknown>;
  repository: string;
  filePath: string;
}

/**
 * A repository provider type: how to read manifest files from one kind of
 * host. Contributed through `gitopsProviderTypeExtensionPoint`; the platform
 * ships none (GitHub and GitLab are their own plugins).
 *
 * The stored id is `<pluginId>.<id>`: the contributing plugin's id qualifies
 * the local `id`, so two plugins can never collide and a plugin can never
 * claim a type another plugin owns.
 */
export interface GitOpsProviderType
  extends Omit<RegistryDefinition<Record<string, unknown>>, "config"> {
  /**
   * The config form. Its parsed value must carry the stored provider fields
   * (`target`, `pathPattern`, `syncInterval`, `deletionPolicy`, optional
   * `baseUrl` and `authToken`): build it with `gitProviderConfigForm`. Fields
   * marked `secret` are encrypted at rest (read from the form itself, never
   * listed twice).
   */
  configForm: FormDefinition;
  /**
   * The stored shape of the type-specific config (the fields beyond the
   * shared columns, kept in the provider row's JSON `config`), with its version
   * and the migrations that carry an older stored value forward. A type with no
   * such fields omits it (version 1, no migrations); a type that later changes
   * the stored extras bumps the version and adds a step, and rows written
   * before the change migrate on read.
   */
  config?: Versioned<Record<string, unknown>>;
  /** Reads the manifest files. */
  scraper: Scraper;
  /**
   * An optional dry run: read the source and return a readable plan of what a
   * sync would create, update and orphan, without writing anything.
   * `gitops.previewProviderSync` runs it with the same runtime config (and
   * decrypted secrets) a real sync uses, so a preview never needs a secret to
   * leave the GitOps plugin.
   */
  preview?: (
    args: GitOpsProviderPreviewArgs,
  ) => Promise<GitOpsProviderPreviewPlan>;
  /**
   * Link to a file in the host's web UI, shown next to synced entities.
   * `null` when the type cannot build a stable link (the UI then shows the
   * repository and path as text). The provider's `target` and its non-secret
   * JSON `config` are passed so a type whose host is not derivable from
   * `repository` (a Backstage catalog) can build the link from its base URL.
   */
  sourceUrl?: (args: GitOpsSourceUrlArgs) => string | null;
}

/** What a contributing plugin receives from the provider-type extension point. */
export interface GitOpsProviderTypeExtensionPoint {
  /**
   * Register a repository provider type. The stored id becomes
   * `<contributingPluginId>.<type.id>`; a duplicate throws naming both plugins.
   */
  register(type: GitOpsProviderType): void;
}

/** Register a repository provider type (config form and scraper) with GitOps. */
export const gitopsProviderTypeExtensionPoint =
  createExtensionPoint<GitOpsProviderTypeExtensionPoint>({
    plugin: pluginMetadata,
    id: "providerType",
    contributions: { register: { ids: "local" } },
    description:
      "Add a repository host (config form, scraper, source links) GitOps can sync from.",
    since: "1.0.0",
  });
