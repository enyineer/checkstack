import { createOwnedRegistry } from "@checkstack/backend-api";
import type { FilterAccessibleIds } from "@checkstack/command-backend-api";
import { extractErrorMessage, resolveText } from "@checkstack/common";
import type { ConnectionUsageContributor } from "@checkstack/integration-backend-api";
import type { ConnectionUsage } from "@checkstack/integration-common";

/**
 * Ask every contributor what uses the connection and split the answer into the
 * objects the caller may see and a count of the rest. A contributor that fails
 * makes the answer incomplete, never "not used".
 *
 * PURE apart from the injected functions: `connection-usage.test.ts` pins who
 * sees which name.
 */
export async function aggregateConnectionUsage({
  contributors,
  filterReadableIds,
  connectionId,
  onError,
}: {
  contributors: readonly ConnectionUsageContributor[];
  filterReadableIds: FilterAccessibleIds;
  connectionId: string;
  onError?: (input: { contributorId: string; message: string }) => void;
}): Promise<ConnectionUsage> {
  const answers = await Promise.all(
    contributors.map(async (contributor) => {
      try {
        const found = await contributor.listUses({ connectionId });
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
export function createConnectionUsageRegistry() {
  const contributors = createOwnedRegistry<ConnectionUsageContributor>({
    name: "integration.connection-usage",
    idMode: "global", notNamespaced: "the id is the plugin id, checked in validate",
    idOf: (contributor) => contributor.id,
    validate: ({ id, owner }) => {
      if (id !== owner.pluginId && !id.startsWith(`${owner.pluginId}.`)) {
        throw new Error(
          `Plugin '${owner.pluginId}': connection usage source "${id}" must be "${owner.pluginId}" ` +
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
      contributor: ConnectionUsageContributor;
      owner: { pluginId: string };
    }): void {
      contributors.register({ owner, definition: contributor });
    },
    list: (): ConnectionUsageContributor[] => contributors.list(),
  };
}
