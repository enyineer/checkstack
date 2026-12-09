import { implement, ORPCError } from "@orpc/server";
import { isRuleGranted } from "@checkstack/common";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  type RpcContext,
} from "@checkstack/backend-api";
import {
  USAGE_REPORTING_MANAGE_RULE_ID,
  usageReportingContract,
} from "@checkstack/usage-reporting-common";
import type { UsageRecorder } from "./recorder";
import type { UsageReportingService } from "./service";

/**
 * Whether the caller may take the consent decision: holds the manage rule (or
 * `*`). Used only to decide whether `getStatus` reports `needsDecision`; the
 * mutating procedures are gated by the contract itself.
 */
export function canDecideFor({
  accessRules,
}: {
  accessRules: readonly string[] | undefined;
}): boolean {
  return isRuleGranted({
    granted: accessRules ?? [],
    rule: USAGE_REPORTING_MANAGE_RULE_ID,
  });
}

const decisionRights = (context: RpcContext): boolean => {
  const user = context.user;
  return (
    user?.type === "user" && canDecideFor({ accessRules: user.accessRules })
  );
};

/**
 * The usage reporting router. The browser-fed `record*` handlers never look at
 * who the user is: the data is anonymous aggregate counters.
 */
export const createUsageReportingRouter = ({
  service,
  recorder,
}: {
  service: UsageReportingService;
  recorder: Pick<UsageRecorder, "recordUiEvents" | "recordClientErrors">;
}) => {
  const os = implement(usageReportingContract)
    .$context<RpcContext>()
    .use(correlationMiddleware)
    .use(autoAuthMiddleware);

  return os.router({
    getStatus: os.getStatus.handler(({ context }) =>
      service.getStatus({ canDecide: decisionRights(context) }),
    ),

    setLevel: os.setLevel.handler(async ({ input, context }) => {
      const result = await service.setLevel({
        level: input.level,
        canDecide: decisionRights(context),
      });
      if (!result.ok) {
        throw new ORPCError("CONFLICT", {
          message:
            "The usage reporting level is set by the environment (CHECKSTACK_USAGE_REPORTING or DO_NOT_TRACK) and cannot be changed here.",
        });
      }
      return result.status;
    }),

    previewReport: os.previewReport.handler(async ({ input }) => ({
      report: await service.previewReport({ level: input.level }),
    })),

    getLastReport: os.getLastReport.handler(() => service.getLastReport()),

    recordUiEvents: os.recordUiEvents.handler(({ input }) => ({
      accepted: recorder.recordUiEvents({ events: input }),
    })),

    recordClientErrors: os.recordClientErrors.handler(({ input }) => ({
      accepted: recorder.recordClientErrors({ errors: input.errors }),
    })),
  });
};
