/**
 * Pure, DOM-free display helpers for the connection-roster status indicator.
 *
 * A connection's status comes from a manual "Test connection" run. Until a
 * test has run there is no signal at all (a neutral "Not tested yet"), a
 * successful test is `up` ("Connected") and a failed test is `down`
 * ("Failed"). Rendered through the Porcelain `StatusBadge` in both the desktop
 * table cell and the mobile card. Kept here so the branch logic can be
 * unit-tested without rendering React.
 */

import type { ConnectionTestResult, StatusOrNeutral } from "@checkstack/common";

export interface ConnectionStatusPresentation {
  label: string;
  status: StatusOrNeutral;
}

/**
 * Resolve a connection's status presentation from its last test result. An
 * absent result is the resting neutral state ("Not tested yet"); a result maps
 * to `up` ("Working") or `down` ("Not working"), as on every settings page.
 */
export function presentConnectionStatus({
  testResult,
}: {
  testResult: Pick<ConnectionTestResult, "ok" | "message"> | undefined;
}): ConnectionStatusPresentation {
  if (!testResult) return { label: "Not tested yet", status: "neutral" };
  if (testResult.ok) return { label: "Working", status: "up" };
  return { label: "Not working", status: "down" };
}
