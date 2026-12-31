import { pluginMetadata } from "@checkstack/notification-common";
import { createServiceRef } from "@checkstack/backend-api";
import type { NotificationFailureKind } from "./strategy";

/**
 * How a channel that answered `pending` reports what became of the message: the
 * outcome is recorded in the delivery log and fires the same hooks as a channel
 * that knows it at once. Best effort like every delivery record, it never throws.
 */
export interface DeliveryReportService {
  report(args: {
    notificationId: string;
    /** The channel that carried the message (`<pluginId>.<strategyId>`). */
    strategyQualifiedId: string;
    result:
      | { ok: true }
      /** Nothing was sent, because this (a sentence for the log) made it unnecessary. */
      | { ok: true; notNeeded: string }
      | { ok: false; error: string; failure?: NotificationFailureKind };
    /** The channel tries again and reports that outcome too. */
    willRetry?: boolean;
    durationMs: number;
  }): Promise<void>;
}

export const deliveryReportServiceRef = createServiceRef<DeliveryReportService>(
  { plugin: pluginMetadata, id: "deliveryReport" },
);
