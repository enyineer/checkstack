import { createExtensionPoint } from "@checkstack/backend-api";
import {
  extractErrorMessage,
  type AccessRule,
  type PluginMetadata,
} from "@checkstack/common";
import type { SecretReference, SecretUsage } from "@checkstack/secrets-common";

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
  /** Stable source id, e.g. "healthcheck". */
  sourceId: string;
  /** Human label of the referencing kind, e.g. "Check". */
  kindLabel: string;
  /** The read rule guarding the referencing objects (by `objectId`). */
  access: {
    pluginMetadata: Pick<PluginMetadata, "pluginId">;
    rule: Pick<AccessRule, "qualifiedId" | "resource" | "level">;
  };
  /** Every reference, optionally narrowed to `secretNames`. */
  listReferences(input: {
    secretNames?: readonly string[];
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
  createExtensionPoint<SecretReferenceExtensionPoint>(
    "secrets.reference",
  );

/** Narrow object ids to the ones the CALLER may read (see command-backend). */
export type FilterReadableIds = (params: {
  pluginMetadata: Pick<PluginMetadata, "pluginId">;
  rule: Pick<AccessRule, "qualifiedId" | "resource" | "level">;
  ids: string[];
}) => Promise<Set<string>>;

/**
 * Fan out to every contributor and split the references into the ones the
 * caller may see and per-secret hidden counts. A contributor that throws is
 * isolated and reported in `inaccessibleSources` (its references are unknown,
 * so callers must not treat its secrets as unused).
 *
 * PURE apart from the injected functions: the behavioral tests pin the
 * visible / hidden split per principal kind (rlac.md rule 1).
 */
export async function aggregateSecretUsage({
  contributors,
  filterReadableIds,
  secretNames,
  onError,
}: {
  contributors: readonly SecretReferenceContributor[];
  filterReadableIds: FilterReadableIds;
  secretNames?: readonly string[];
  onError?: (input: { sourceId: string; message: string }) => void;
}): Promise<SecretUsage> {
  const wanted =
    secretNames && secretNames.length > 0 ? new Set(secretNames) : undefined;
  const results = await Promise.all(
    contributors.map(async (contributor) => {
      try {
        const listed = await contributor.listReferences({
          secretNames: wanted ? [...wanted] : undefined,
        });
        const candidates = listed.filter(
          (c) => !wanted || wanted.has(c.secretName),
        );
        const ids = [...new Set(candidates.map((c) => c.objectId))];
        const readable =
          ids.length === 0
            ? new Set<string>()
            : await filterReadableIds({
                pluginMetadata: contributor.access.pluginMetadata,
                rule: contributor.access.rule,
                ids,
              });
        return { contributor, candidates, readable, failed: false };
      } catch (error) {
        onError?.({
          sourceId: contributor.sourceId,
          message: extractErrorMessage(error),
        });
        return {
          contributor,
          candidates: [],
          readable: new Set<string>(),
          failed: true,
        };
      }
    }),
  );

  const references: SecretReference[] = [];
  const hiddenCounts: Record<string, number> = {};
  const inaccessibleSources: string[] = [];
  for (const { contributor, candidates, readable, failed } of results) {
    if (failed) {
      inaccessibleSources.push(contributor.sourceId);
      continue;
    }
    for (const candidate of candidates) {
      if (readable.has(candidate.objectId)) {
        references.push({
          ...candidate,
          sourceId: contributor.sourceId,
          kindLabel: contributor.kindLabel,
        });
      } else {
        hiddenCounts[candidate.secretName] =
          (hiddenCounts[candidate.secretName] ?? 0) + 1;
      }
    }
  }
  references.sort(
    (a, b) =>
      a.secretName.localeCompare(b.secretName) ||
      a.kindLabel.localeCompare(b.kindLabel) ||
      a.objectName.localeCompare(b.objectName),
  );
  return { references, hiddenCounts, inaccessibleSources };
}

/** Registry of contributors (identical on every pod: every pod loads every plugin). */
export function createSecretReferenceRegistry() {
  const contributors = new Map<string, SecretReferenceContributor>();
  return {
    register(contributor: SecretReferenceContributor): void {
      if (contributors.has(contributor.sourceId)) {
        throw new Error(
          `Secret reference source "${contributor.sourceId}" is already registered.`,
        );
      }
      contributors.set(contributor.sourceId, contributor);
    },
    list(): SecretReferenceContributor[] {
      return [...contributors.values()];
    },
  };
}

export type SecretReferenceRegistry = ReturnType<
  typeof createSecretReferenceRegistry
>;
