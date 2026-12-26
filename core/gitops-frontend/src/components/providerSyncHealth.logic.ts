/**
 * Pure classification of a Git provider's sync health into a StatusKind, used
 * to drive the provider row's StatusBadge. Kept free of any React/JSX so it can
 * be unit-tested in isolation.
 */

import type { StatusOrNeutral } from "@checkstack/common";

export interface SyncHealthInput {
  lastSyncAt: Date | null;
  lastSyncError: string | null;
}

export interface SyncHealthResult {
  status: StatusOrNeutral;
  label: string;
}

/**
 * Classify provider sync health:
 * - an error present (regardless of last-sync time) reads as "Sync error" (down)
 * - a successful sync with no error reads as "Synced" (up)
 * - never synced and no error reads as "Never synced" (no data)
 */
export const classifySyncHealth = ({
  lastSyncAt,
  lastSyncError,
}: SyncHealthInput): SyncHealthResult => {
  if (lastSyncError) {
    return { status: "down", label: "Sync error" };
  }
  if (lastSyncAt) {
    return { status: "up", label: "Synced" };
  }
  return { status: "nodata", label: "Never synced" };
};
