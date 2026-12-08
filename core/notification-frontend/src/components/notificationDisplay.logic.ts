/**
 * Pure, DOM-free display helpers for the notification-frontend surfaces
 * (inbox rows, delivery attempts, channel cards).
 *
 * These derive the visual classification (Porcelain status, formatted
 * figures) shown by the cards and tables. They live here so the branch
 * logic can be unit-tested without rendering React, mirroring `slo-frontend`'s
 * `sloDisplay.logic.ts`.
 */

import type { StatusOrNeutral } from "@checkstack/common";
import type { Notification } from "@checkstack/notification-common";

/** Human label and Porcelain status shown on a notification importance badge. */
export interface ImportancePresentation {
  label: string;
  status: StatusOrNeutral;
}

/**
 * Map a notification's importance to its Porcelain status and label:
 * critical -> down, warning -> degraded, info -> neutral (the word alone, no
 * glyph - "info" is not a health state). The labels match the prior Badge
 * copy ("Critical" / "Warning" / "Info") verbatim.
 */
export function presentImportance({
  importance,
}: {
  importance: Notification["importance"];
}): ImportancePresentation {
  switch (importance) {
    case "critical": {
      return { label: "Critical", status: "down" };
    }
    case "warning": {
      return { label: "Warning", status: "degraded" };
    }
    default: {
      return { label: "Info", status: "neutral" };
    }
  }
}

export interface DeliveryAttemptLike {
  status: "success" | "failure";
}

/**
 * Count successes and failures across the already-fetched attempts on the
 * current page. Derived purely from the page slice (no new query), so the
 * figures describe "this page" exactly as the table below does.
 */
export function summarizeDeliveryAttempts({
  attempts,
}: {
  attempts: ReadonlyArray<DeliveryAttemptLike>;
}): { successes: number; failures: number } {
  let successes = 0;
  let failures = 0;
  for (const attempt of attempts) {
    if (attempt.status === "success") {
      successes += 1;
    } else {
      failures += 1;
    }
  }
  return { successes, failures };
}
