import type { TriageCoverageGap } from "@checkstack/triage-backend-api";
import { SYSTEM_OBJECT_TYPE, type TriageAuthClient } from "./triage-scope";

/** The most ids `auth.getObjectOwners` takes per call. */
export const OWNER_LOOKUP_BATCH = 2000;

/** The ids of `systemIds` that no owner team claims, in input order. */
export async function listSystemIdsWithoutOwner({
  authClient,
  systemIds,
}: {
  authClient: Pick<TriageAuthClient, "getObjectOwners">;
  systemIds: readonly string[];
}): Promise<string[]> {
  const owned = new Set<string>();
  for (let start = 0; start < systemIds.length; start += OWNER_LOOKUP_BATCH) {
    const { owners } = await authClient.getObjectOwners({
      objectType: SYSTEM_OBJECT_TYPE,
      objectIds: systemIds.slice(start, start + OWNER_LOOKUP_BATCH),
    });
    for (const owner of owners) owned.add(owner.objectId);
  }
  return systemIds.filter((id) => !owned.has(id));
}

/**
 * Home's "without owning team" gap: systems of the scope that no team owns (no
 * owner-team relation on the system). One batched relation read per 2000
 * systems, never one per system. Triage links it to the systems list filtered
 * to exactly these systems (`?coverage=catalog.no-owner`).
 */
export function createNoOwnerCoverageGap({
  authClient,
}: {
  authClient: Pick<TriageAuthClient, "getObjectOwners">;
}): TriageCoverageGap {
  return {
    id: "catalog.no-owner",
    label: "without owning team",
    order: 10,
    describe: async ({ systemIds }) => ({
      systemIds: await listSystemIdsWithoutOwner({ authClient, systemIds }),
    }),
  };
}
