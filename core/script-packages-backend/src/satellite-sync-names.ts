import type { SatelliteSyncState } from "@checkstack/script-packages-common";

export interface SatelliteSyncRow extends SatelliteSyncState {
  /** Display name of the satellite; null when it no longer exists. */
  satelliteName: string | null;
}

/**
 * Attach each satellite's display name to its sync-state rows with ONE
 * lookup for the whole list (never one per row). A satellite the lookup does
 * not know (deleted) keeps `satelliteName: null`.
 */
export async function withSatelliteNames({
  items,
  listSatelliteNames,
}: {
  items: SatelliteSyncState[];
  listSatelliteNames(): Promise<ReadonlyMap<string, string>>;
}): Promise<SatelliteSyncRow[]> {
  if (items.length === 0) return [];
  const names = await listSatelliteNames();
  return items.map((item) => ({
    ...item,
    satelliteName: names.get(item.satelliteId) ?? null,
  }));
}
