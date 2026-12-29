import {
  implementContract,
  type ContractRouter,
} from "@checkstack/backend-api";
import { problemsContract } from "@checkstack/problems-common";
import type { ProblemsService } from "./service";

const os = implementContract(problemsContract);

/**
 * The problems router. Every read is authorized PER KIND in the service
 * (each kind's gate, resolved once per request), not by a contract rule.
 * The retention get/update procedures are implemented by `registerSettings`.
 */
export function createProblemsRouter({
  service,
}: {
  service: ProblemsService;
}): Omit<ContractRouter<typeof problemsContract>, "getRetentionSettings" | "setRetentionSettings"> {
  return {
    listProblems: os.listProblems.handler(async ({ input, context }) =>
      service.listProblems({ user: context.user, auth: context.auth, input }),
    ),
    listRecurringProblems: os.listRecurringProblems.handler(async ({ input, context }) =>
      service.listRecurringProblems({ user: context.user, auth: context.auth, input }),
    ),
    getProblem: os.getProblem.handler(async ({ input, context }) =>
      service.getProblem({ user: context.user, auth: context.auth, id: input.id }),
    ),
    getProblemCounts: os.getProblemCounts.handler(async ({ input, context }) =>
      service.getProblemCounts({
        user: context.user,
        auth: context.auth,
        ...(input.systemIds ? { systemIds: input.systemIds } : {}),
        ...(input.environmentId === undefined ? {} : { environmentId: input.environmentId }),
      }),
    ),
    setProblemResponder: os.setProblemResponder.handler(async ({ input, context }) =>
      service.setProblemResponder({
        user: context.user,
        auth: context.auth,
        id: input.id,
        userId: input.userId,
        onlyIfUnset: input.onlyIfUnset ?? false,
      }),
    ),
    listProblemKinds: os.listProblemKinds.handler(async () => service.listProblemKinds()),
    listActiveProblems: os.listActiveProblems.handler(async ({ input }) =>
      service.listActiveProblems(input),
    ),
    listLinkedProblems: os.listLinkedProblems.handler(async ({ input, context }) =>
      service.listLinkedProblems({
        user: context.user,
        auth: context.auth,
        linkTypeId: input.linkTypeId,
        objectId: input.objectId,
      }),
    ),
  };
}
