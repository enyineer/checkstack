import { createExtensionPoint } from "@checkstack/backend-api";

/** Reaction to a system being deleted. */
export type StatusPageSystemDeletedListener = (args: {
  systemId: string;
}) => Promise<void>;

/**
 * status-page-backend OWNS this contract; the plugin that owns systems
 * (catalog-backend) SUPPLIES the deletions, so the platform never imports a
 * domain package (see dependencies.md).
 *
 * Subscribers' `system_ids` filters are text ids with no foreign key into the
 * catalog, so a deleted system would stay in them forever. The owner calls the
 * listener (once per cluster) whenever a system is deleted.
 */
export interface StatusPageSystemDeletionExtensionPoint {
  provideSystemDeletions(
    subscribe: (listener: StatusPageSystemDeletedListener) => void,
  ): void;
}

/**
 * Supply the system deletions that strip a deleted system from email
 * subscribers' filters, without status-page-backend importing the catalog.
 */
export const statusPageSystemDeletionExtensionPoint =
  createExtensionPoint<StatusPageSystemDeletionExtensionPoint>(
    "status-page.systemDeletion",
  );
