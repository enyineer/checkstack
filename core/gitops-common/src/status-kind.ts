/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { ProvenanceStatus } from "./provenance-types";

const PROVENANCE_STATUS_KIND: Readonly<Record<ProvenanceStatus, StatusOrNeutral>> = {
  synced: "up",
  error: "down",
  orphaned: "degraded",
};

/**
 * A GitOps-managed object's provenance status. An object that was never
 * synced has no provenance: pass `undefined` for no data.
 */
export function provenanceStatusToKind({
  status,
}: {
  status: ProvenanceStatus | undefined;
}): StatusOrNeutral {
  return status === undefined ? "nodata" : PROVENANCE_STATUS_KIND[status];
}
