import type { GitOpsManagedEntity } from "@checkstack/gitops-backend-api";
import { parseEntityDocuments } from "./document-parser";

/** What a provider's preview gets to know about an object it already manages. */
export function managedEntityOf(row: {
  entityName: string;
  entityTitle: string | null;
  lastSyncHash: string;
  status: string;
}): GitOpsManagedEntity {
  return {
    name: row.entityName,
    ...(row.entityTitle ? { title: row.entityTitle } : {}),
    // The rule of a sync: it skips a document it has already applied.
    isUnchanged: ({ content }) => {
      if (row.status !== "synced") return false;
      const { entities } = parseEntityDocuments({ content });
      return entities.some(
        ({ entity, contentHash }) =>
          entity.metadata.name === row.entityName && contentHash === row.lastSyncHash,
      );
    },
  };
}
