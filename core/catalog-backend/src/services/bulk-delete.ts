import { extractErrorMessage, type Logger } from "@checkstack/common";
import type { GitOpsLockService } from "@checkstack/backend-api";
import type { CatalogBulkDeleteResult } from "@checkstack/catalog-common";

/** The caller's ids, split by the `bulk` access mode before the handler ran. */
export interface BulkPartition {
  authorizedIds: readonly string[];
  deniedIds: readonly string[];
}

/**
 * Delete many objects of one kind, with a result per id in the order asked
 * for. Only authorized ids are touched: without a partition the caller's
 * rights are not proven, so every id is `forbidden`. An object managed in Git
 * is skipped, and one failure does not stop the rest.
 */
export async function deleteMany({
  ids,
  partition,
  kind,
  lock,
  deleteOne,
  logger,
}: {
  ids: readonly string[];
  partition: BulkPartition | undefined;
  /** GitOps kind, for the "managed in Git" check. */
  kind: "System" | "Group" | "Environment";
  /** Absent when GitOps is not loaded: nothing is locked then. */
  lock: GitOpsLockService | undefined;
  /** Returns whether there was something to delete. */
  deleteOne: (id: string) => Promise<boolean>;
  logger: Logger;
}): Promise<{ results: CatalogBulkDeleteResult[] }> {
  const authorized = new Set(partition?.authorizedIds);
  const results: CatalogBulkDeleteResult[] = [];
  for (const id of new Set(ids)) {
    if (!authorized.has(id)) {
      results.push({ id, status: "forbidden" });
      continue;
    }
    try {
      if (await lock?.isLocked({ kind, entityId: id })) {
        results.push({ id, status: "managedInGit" });
        continue;
      }
      results.push({ id, status: (await deleteOne(id)) ? "deleted" : "notFound" });
    } catch (error) {
      logger.error(
        `Bulk delete: could not delete ${kind} ${id}: ${extractErrorMessage(error)}`,
      );
      results.push({ id, status: "error" });
    }
  }
  return { results };
}
