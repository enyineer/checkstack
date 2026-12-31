import type { UsageReportingStatus } from "@checkstack/usage-reporting-common";

/** The slice of the status the visibility decision reads. */
export type ConsentStatus = Pick<UsageReportingStatus, "needsDecision" | "source">;

/**
 * Whether the consent dialog opens. The choice is REQUIRED: once it opens it
 * stays open until the admin picks a level (sharing, or "Don't share"); there
 * is no "decide later". The backend only sets `needsDecision` for a platform
 * admin and never while the environment fixes the level, but the client
 * re-checks `source` so a stale or hand-edited response cannot open it. Kiosk
 * mode never shows it (nobody is there to choose).
 */
export function shouldShowConsent({
  signedIn,
  kiosk,
  status,
}: {
  signedIn: boolean;
  kiosk: boolean;
  status: ConsentStatus | undefined;
}): boolean {
  if (!signedIn || kiosk) return false;
  if (status === undefined) return false;
  if (status.source === "environment") return false;
  return status.needsDecision;
}
