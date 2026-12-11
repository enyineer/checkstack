import { userTypeNeedsAuth } from "@checkstack/common";

/**
 * The part of a procedure's verdict that comes from its `userType` alone: an
 * authenticated-only procedure admits no guest, whatever its rules say. Used for
 * procedures with no access rule (reachable by every caller their userType
 * admits) and for post-filtered ("open") gates, so the real access API agrees
 * with `evaluateGate` (the persona test API) for a guest.
 */
export function signedInVerdict({
  userType,
  loading,
  isAuthenticated,
}: {
  userType: string | undefined;
  loading: boolean;
  isAuthenticated: boolean;
}): { loading: boolean; allowed: boolean } {
  if (!userTypeNeedsAuth({ userType })) return { loading: false, allowed: true };
  if (loading) return { loading: true, allowed: false };
  return { loading: false, allowed: isAuthenticated };
}
