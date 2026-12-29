import { type NotificationAcknowledgeAction } from "@checkstack/notification-backend-api";
import { Versioned } from "@checkstack/common";
import {
  ACKNOWLEDGE_PAGE_ACTION_ID,
  AcknowledgePageActionParamsSchema,
  OncallApi,
  type AcknowledgePageActionParams,
} from "@checkstack/oncall-common";

function isForbidden(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "FORBIDDEN"
  );
}

/**
 * The Acknowledge button of a page notification (chat buttons, and a key press
 * in a phone call through the platform's direct acknowledge). It runs the REAL
 * `acknowledgePage` procedure as the person who answered, so the same access
 * rules as the UI apply: being paged on the page, or else the Respond
 * capability (or a team Responder role) plus read access to the system.
 */
export function createAcknowledgePageAction({
  isPageOpen,
}: {
  /** Whether nobody acknowledged the page yet. */
  isPageOpen: (args: { pageId: string }) => Promise<boolean>;
}): NotificationAcknowledgeAction<AcknowledgePageActionParams> {
  return {
    id: ACKNOWLEDGE_PAGE_ACTION_ID,
    params: new Versioned({
      version: 1,
      schema: AcknowledgePageActionParamsSchema,
    }),
    label: "Acknowledge",
    isStillNeeded: ({ params }) => isPageOpen({ pageId: params.pageId }),
    execute: async ({ params, rpcClient }) => {
      const oncall = rpcClient.forPlugin(OncallApi);
      // The button goes to the people the page was sent to, and being paged is
      // enough to acknowledge THAT page. Someone else holding the operate rule
      // (a follower of the notification, an admin) falls back to the full rule.
      const { status } = await oncall
        .acknowledgeNotifiedPage({ pageId: params.pageId, via: "notification" })
        .catch(async (error: unknown) => {
          if (!isForbidden(error)) throw error;
          return oncall.acknowledgePage({
            systemId: params.systemId,
            pageId: params.pageId,
            via: "notification",
          });
        });
      if (status === "acknowledged") {
        return {
          status: "done",
          message: "On-call alert acknowledged. You are now the responder.",
        };
      }
      return {
        status: "already-done",
        message:
          status === "already-acknowledged"
            ? "Somebody already acknowledged this on-call alert."
            : "This on-call alert is already closed.",
      };
    },
  };
}
