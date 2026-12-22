import { createOwnedRegistry } from "@checkstack/backend-api";
import {
  extractErrorMessage,
  resolveText,
  type AccessRule,
  type PluginMetadata,
} from "@checkstack/common";
import type {
  SecretReferenceContributor,
} from "@checkstack/secrets-backend-api";
import type { SecretReference, SecretUsage } from "@checkstack/secrets-common";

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
          kindLabel: resolveText(contributor.kindLabel),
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

/**
 * Registry of contributors (identical on every pod: every pod loads every
 * plugin). Built on `createOwnedRegistry`: a second contributor with the same
 * `sourceId` throws naming both plugins, a `sourceId` outside the contributing
 * plugin's namespace is rejected (a plugin cannot report as another one), and
 * an uninstalled plugin's source is removed.
 *
 * `sourceId` is a grouping key of the usage payload, never a stored id, and it
 * is the contributing plugin's own id (`healthcheck`), so it is verified
 * against the owner instead of being prefixed.
 */
export function createSecretReferenceRegistry() {
  const contributors = createOwnedRegistry<SecretReferenceContributor>({
    name: "secrets.reference",
    idMode: "global", notNamespaced: "the id is the plugin id, checked in validate",
    idOf: (contributor) => contributor.sourceId,
    validate: ({ id, owner }) => {
      if (id !== owner.pluginId && !id.startsWith(`${owner.pluginId}.`)) {
        throw new Error(
          `Plugin '${owner.pluginId}': secret reference source "${id}" must be "${owner.pluginId}" ` +
            `or start with "${owner.pluginId}.". A plugin cannot report references as another plugin.`,
        );
      }
    },
  });
  return {
    register({
      contributor,
      owner,
    }: {
      contributor: SecretReferenceContributor;
      owner: { pluginId: string };
    }): void {
      contributors.register({ owner, definition: contributor });
    },
    list(): SecretReferenceContributor[] {
      return contributors.list();
    },
  };
}
