import { type NotificationAcknowledgeAction } from "@checkstack/notification-backend-api";
import { Versioned } from "@checkstack/backend-api";
import { ORPCError } from "@orpc/server";
import {
  TRIAGE_ACKNOWLEDGE_ACTION_ID,
  TriageAcknowledgeActionParamsSchema,
  TriageApi,
  type TriageAcknowledgeActionParams,
} from "@checkstack/triage-common";

/**
 * "Acknowledge" button on incident notifications: acknowledges the affected
 * systems' problems through the REAL `acknowledgeSystem` procedure, called as
 * the clicking user. Access (the operate rule, or a team Responder role, plus
 * read on the system) is therefore enforced exactly as in the UI.
 */
export function createTriageAcknowledgeAction(): NotificationAcknowledgeAction<TriageAcknowledgeActionParams> {
  return {
    id: TRIAGE_ACKNOWLEDGE_ACTION_ID,
    params: new Versioned({
      version: 1,
      schema: TriageAcknowledgeActionParamsSchema,
    }),
    label: "Acknowledge",
    execute: async ({ params, rpcClient }) => {
      const triage = rpcClient.forPlugin(TriageApi);
      let done = 0;
      let forbidden = 0;
      for (const systemId of params.systemIds) {
        try {
          await triage.acknowledgeSystem({ systemId });
          done += 1;
        } catch (error) {
          if (
            error instanceof ORPCError &&
            (error.code === "FORBIDDEN" || error.code === "NOT_FOUND")
          ) {
            forbidden += 1;
            continue;
          }
          throw error;
        }
      }
      if (done === 0) {
        // Every system refused: surface as FORBIDDEN so the platform replies
        // with the "not allowed" message.
        throw new ORPCError("FORBIDDEN", {
          message: "Not allowed to acknowledge these systems",
        });
      }
      const suffix =
        forbidden > 0
          ? ` (${forbidden} system${forbidden === 1 ? "" : "s"} skipped: no access)`
          : "";
      return {
        status: "done",
        message: `Acknowledged ${done} system${done === 1 ? "" : "s"} in Checkstack${suffix}.`,
      };
    },
  };
}
