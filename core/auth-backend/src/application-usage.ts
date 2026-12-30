import { createOwnedRegistry } from "@checkstack/backend-api";
import type { ApplicationUsageContributor } from "@checkstack/auth-backend-api";
import type { ApplicationUsage } from "@checkstack/auth-common";
import type { FilterAccessibleIds } from "@checkstack/command-backend-api";
import { extractErrorMessage, resolveText } from "@checkstack/common";

/**
 * Ask every contributor what runs as the application and split the answer into
 * what the caller may see and a count of the rest. A contributor that fails
 * makes the answer incomplete, never "not used".
 */
export async function aggregateApplicationUsage({
  contributors,
  filterReadableIds,
  applicationId,
  onError,
}: {
  contributors: readonly ApplicationUsageContributor[];
  filterReadableIds: FilterAccessibleIds;
  applicationId: string;
  onError?: (input: { contributorId: string; message: string }) => void;
}): Promise<ApplicationUsage> {
  const answers = await Promise.all(
    contributors.map(async (contributor) => {
      try {
        const found = await contributor.listUses({ applicationId });
        const readable = await filterReadableIds({
          ...contributor.access,
          ids: [...new Set(found.map((use) => use.objectId))],
        });
        const visible = found.filter((use) => readable.has(use.objectId));
        return {
          uses: visible.map((use) => ({
            kindLabel: resolveText(contributor.label),
            name: use.objectName,
            ...(use.href ? { href: use.href } : {}),
          })),
          hidden: found.length - visible.length,
          failed: false,
        };
      } catch (error) {
        onError?.({ contributorId: contributor.id, message: extractErrorMessage(error) });
        return { uses: [], hidden: 0, failed: true };
      }
    }),
  );
  return {
    uses: answers
      .flatMap((answer) => answer.uses)
      .toSorted((a, b) => a.kindLabel.localeCompare(b.kindLabel) || a.name.localeCompare(b.name)),
    hiddenCount: answers.reduce((sum, answer) => sum + answer.hidden, 0),
    complete: answers.every((answer) => !answer.failed),
  };
}

/** The contributors, the same on every pod: every pod loads every plugin. */
export function createApplicationUsageRegistry() {
  const contributors = createOwnedRegistry<ApplicationUsageContributor>({
    name: "auth.applicationUsage",
    idMode: "global",
    notNamespaced: "the id is the plugin id, checked in validate",
    idOf: (contributor) => contributor.id,
    validate: ({ id, owner }) => {
      if (id !== owner.pluginId && !id.startsWith(`${owner.pluginId}.`)) {
        throw new Error(
          `Plugin '${owner.pluginId}': application usage source "${id}" must be "${owner.pluginId}" ` +
            `or start with "${owner.pluginId}.".`,
        );
      }
    },
  });
  return {
    register({
      contributor,
      owner,
    }: {
      contributor: ApplicationUsageContributor;
      owner: { pluginId: string };
    }): void {
      contributors.register({ owner, definition: contributor });
    },
    list: (): ApplicationUsageContributor[] => contributors.list(),
  };
}
