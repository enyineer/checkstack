import { pluginMetadata } from "@checkstack/secrets-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { AccessRule, PluginMetadata, Text } from "@checkstack/common";
import type { SecretReference } from "@checkstack/secrets-common";

/**
 * A reference candidate as reported by its owning plugin. The aggregator adds
 * the contributor's `sourceId` / `kindLabel` and decides, per caller, whether
 * it is shown or only counted.
 */
export type SecretReferenceCandidate = Omit<
  SecretReference,
  "sourceId" | "kindLabel"
>;

/**
 * A plugin that stores `${{ secrets.NAME }}` references reports them here.
 * The secrets platform DEFINES this contract; each owning plugin (health
 * checks, automations, integrations, GitOps, telemetry) CONTRIBUTES an
 * implementation from its own `init` - the platform imports no domain plugin.
 *
 * `listReferences` MUST read shared storage (the plugin's own Postgres tables,
 * compute-on-read) so every pod answers the same, and MUST NOT include
 * platform-internal markers (inline credential refs). It returns EVERY
 * reference; the aggregator filters by the caller's read access on
 * `access.rule` (global rule OR team grant on the object id) and only counts
 * the rest, so a contributor cannot leak object names by forgetting a check.
 */
export interface SecretReferenceContributor {
  /**
   * Stable source id the usage payload and the list filter group by. It is the
   * contributing plugin's id, or `<pluginId>.<name>` when a plugin reports more
   * than one kind of reference (for example `healthcheck` or `healthcheck.run`).
   * The registry rejects an id outside the contributing plugin's namespace.
   */
  sourceId: string;
  /** Name of the referencing kind people read, e.g. "Check". */
  kindLabel: Text;
  /** The read rule guarding the referencing objects (by `objectId`). */
  access: {
    pluginMetadata: Pick<PluginMetadata, "pluginId">;
    rule: Pick<AccessRule, "qualifiedId" | "resource" | "level">;
  };
  /** Every reference, optionally narrowed to `secretNames`. */
  listReferences(input: {
    secretNames?: readonly string[];
    signal?: AbortSignal;
  }): Promise<SecretReferenceCandidate[]>;
}

export interface SecretReferenceExtensionPoint {
  register(contributor: SecretReferenceContributor): void;
}

/**
 * Report the `${{ secrets.NAME }}` references a plugin stores, so secret
 * usage can be listed and checked before deletion.
 */
export const secretReferenceExtensionPoint =
  createExtensionPoint<SecretReferenceExtensionPoint>({
    plugin: pluginMetadata,
    id: "reference",
    contributions: { register: { ids: "given", idAt: "sourceId" } },
    description: "Report the `${{ secrets.NAME }}` references a plugin stores, so secret usage can be listed and checked before deletion.",
    since: "1.0.0",
  });
