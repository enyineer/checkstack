import type { DeliveryReportService } from "@checkstack/notification-backend-api";
import { CALL_NOT_NEEDED } from "@checkstack/voice-backend-api";
import type { CallService } from "./call-service";

/**
 * Tell the notification platform how a call went. The voice channel answers
 * `pending` when it queues a call, so this is the only record of its delivery.
 */
export function createCallReporter({
  getRecord,
  deliveryReports,
}: {
  getRecord: CallService["getRecord"];
  deliveryReports: DeliveryReportService;
}) {
  return async ({
    callId,
    status,
    detail,
    willRetry = false,
  }: {
    callId: string;
    status: string;
    detail?: string;
    willRetry?: boolean;
  }): Promise<void> => {
    const call = await getRecord({ callId });
    if (!call?.notificationId || !call.strategyQualifiedId) return;
    await deliveryReports.report({
      notificationId: call.notificationId,
      strategyQualifiedId: call.strategyQualifiedId,
      result:
        status === CALL_NOT_NEEDED
          ? { ok: true, notNeeded: detail ?? "The call was not needed" }
          : status === "completed"
            ? { ok: true }
            : { ok: false, error: detail ?? "The call did not reach anybody" },
      willRetry,
      durationMs: Math.max(
        0,
        call.updatedAt.getTime() - call.createdAt.getTime(),
      ),
    });
  };
}
