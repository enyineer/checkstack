import { implement, ORPCError } from "@orpc/server";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  type AuthUser,
  type RealUser,
  type RpcContext,
} from "@checkstack/backend-api";
import { triageContract } from "@checkstack/triage-common";
import { TriageInputError, type TriageService } from "./service";

function principalOf(context: RpcContext): AuthUser {
  const user = context.user;
  if (!user) throw new ORPCError("UNAUTHORIZED");
  return user;
}

function realUserOf(context: RpcContext): RealUser {
  const user = context.user;
  if (!user || user.type !== "user") throw new ORPCError("UNAUTHORIZED");
  return user;
}

async function asBadRequest<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof TriageInputError) {
      throw new ORPCError("BAD_REQUEST", { message: error.message });
    }
    throw error;
  }
}

/**
 * Triage router. Global rules are enforced by `autoAuthMiddleware` from the
 * contract; acknowledge's per-system MANAGE check is the contract's
 * `parentScope`; the per-source issue gate is applied inside the service
 * (`gateSources`, pinned by `gate.test.ts`).
 */
export function createTriageRouter({ service }: { service: TriageService }) {
  const os = implement(triageContract)
    .$context<RpcContext>()
    .use(correlationMiddleware)
    .use(autoAuthMiddleware);

  return os.router({
    getIssues: os.getIssues.handler(({ input, context }) =>
      service.getIssues({ principal: principalOf(context), input }),
    ),

    getIssueCount: os.getIssueCount.handler(({ input, context }) =>
      service.getIssueCount({
        principal: principalOf(context),
        scope: input.scope,
      }),
    ),

    acknowledgeSystem: os.acknowledgeSystem.handler(
      async ({ input, context }) => {
        const user = realUserOf(context);
        const acknowledgement = await service.acknowledge({
          userId: user.id,
          userName: user.name ?? user.email ?? user.id,
          systemId: input.systemId,
          note: input.note?.trim() || null,
        });
        return { acknowledgement };
      },
    ),

    unacknowledgeSystem: os.unacknowledgeSystem.handler(async ({ input }) => {
      await service.unacknowledge({ systemId: input.systemId });
      return { ok: true as const };
    }),

    snoozeSystem: os.snoozeSystem.handler(({ input, context }) =>
      asBadRequest(() =>
        service.snooze({
          userId: realUserOf(context).id,
          systemId: input.systemId,
          until: new Date(input.until),
        }),
      ),
    ),

    unsnoozeSystem: os.unsnoozeSystem.handler(async ({ input, context }) => {
      await service.unsnooze({
        userId: realUserOf(context).id,
        systemId: input.systemId,
      });
      return { ok: true as const };
    }),

    getMyTasks: os.getMyTasks.handler(({ context }) =>
      service.getMyTasks({ principal: principalOf(context) }),
    ),
  });
}
