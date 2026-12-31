import { countLabel } from "@checkstack/common";
import type {
  CatalogBulkDeleteResult,
  CatalogBulkDeleteStatus,
} from "@checkstack/catalog-common";

/** What a group delete does to its systems: they stay. */
export function groupDeleteLoses({ systemCount }: { systemCount: number }): string {
  if (systemCount === 0) return "No system is in it.";
  return `Its ${countLabel({ count: systemCount, singular: "system" })} ${
    systemCount === 1 ? "stays, it just leaves" : "stay, they just leave"
  } this group.`;
}

/** Why an object stayed, short enough to stand side by side in one message. */
const KEPT_REASON: Partial<Record<CatalogBulkDeleteStatus, string>> = {
  managedInGit: "managed in Git",
  forbidden: "not yours to delete",
  error: "failed",
};

/**
 * The ONE message after a bulk delete: "2 systems deleted. Kept: 1 managed in
 * Git, 1 failed." What was already gone counts as deleted.
 */
export function bulkDeleteMessage({
  results,
  singular,
}: {
  results: readonly CatalogBulkDeleteResult[];
  /** "system" */
  singular: string;
}): { text: string; complete: boolean } {
  const kept = new Map<string, number>();
  for (const { status } of results) {
    const reason = KEPT_REASON[status];
    if (reason) kept.set(reason, (kept.get(reason) ?? 0) + 1);
  }
  const keptCount = [...kept.values()].reduce((sum, count) => sum + count, 0);
  const deleted = `${countLabel({ count: results.length - keptCount, singular })} deleted.`;
  if (keptCount === 0) return { text: deleted, complete: true };
  const reasons = [...kept].map(([reason, count]) => `${count} ${reason}`);
  return { text: `${deleted} Kept: ${reasons.join(", ")}.`, complete: false };
}

/** The ONE message after adding several at once; `ok` when all went through. */
export function bulkAddMessage({
  total,
  failed,
  ok,
}: {
  total: number;
  failed: number;
  ok: string;
}): string {
  if (failed === 0) return ok;
  if (failed === total) return "Could not add them. Try again.";
  return `Could not add ${failed} of ${total}. The others were added.`;
}
