/**
 * Pure, DOM-free display helpers for the connection-roster status indicator.
 *
 * A connection's status comes from a manual "Test connection" run. Until a
 * test has run there is no signal at all (a neutral "Untested" word), a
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
 * absent result is the resting neutral state ("Untested"); a result maps to
 * `up` ("Connected") or `down` ("Failed"). The "Connected"/"Failed" labels are
 * test-visible and must not change.
 */
export function presentConnectionStatus({
  testResult,
}: {
  testResult: Pick<ConnectionTestResult, "ok" | "message"> | undefined;
}): ConnectionStatusPresentation {
  if (!testResult) return { label: "Untested", status: "neutral" };
  if (testResult.ok) return { label: "Connected", status: "up" };
  return { label: "Failed", status: "down" };
}
