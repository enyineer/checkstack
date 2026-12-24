import { pluginMetadata } from "@checkstack/outbound-proxy-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { Text } from "@checkstack/common";
import type { PinnedArtifactInput } from "@checkstack/outbound-proxy-common";

/**
 * What a feature contributes: a named source of the pinned artifacts it
 * downloads (title, URL, SHA-256, size, license). `list` runs on demand (the offline
 * bundle export), so it may read the feature's own catalog. The id qualifies as
 * `<pluginId>.<id>`: a feature with several catalogs registers one provider per
 * catalog.
 */
export interface PinnedArtifactProvider {
  /** Local id, unique within the contributing plugin (`"speech-models"`). */
  id: string;
  /** What people call this catalog ("Speech models"), shown in the offline bundle export. */
  label: Text;
  list(args: {
    /** Aborts when the export gives up on this provider. */
    signal: AbortSignal;
  }): readonly PinnedArtifactInput[] | Promise<readonly PinnedArtifactInput[]>;
}

/** The handle a contributing plugin receives. Bound to the calling plugin. */
export interface PinnedArtifactExtensionPoint {
  /** Throws, naming both plugins, when the id is already registered. */
  register(provider: PinnedArtifactProvider): void;
}

/**
 * Features describe the artifacts they pin, so an admin can export one offline
 * bundle (manifest + download script) for an air-gapped install.
 *
 * ```ts
 * // The files your feature downloads. `title` says in words what a file is.
 * const modelCatalog: PinnedArtifactInput[] = [];
 *
 * env.getExtensionPoint(pinnedArtifactExtensionPoint).register({
 *   id: "speech-models",
 *   label: "Speech models",
 *   list: () => modelCatalog,
 * });
 * ```
 */
export const pinnedArtifactExtensionPoint =
  createExtensionPoint<PinnedArtifactExtensionPoint>({
    plugin: pluginMetadata,
    id: "pinnedArtifact",
    contributions: { register: { ids: "local" } },
    description:
      "List the artifacts a feature downloads (URL, hash, size, license) for the offline bundle.",
    since: "1.0.0",
  });
