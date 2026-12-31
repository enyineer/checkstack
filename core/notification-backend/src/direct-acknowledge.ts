import type { RpcClient } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { extractErrorMessage, resolveText } from "@checkstack/common";
import type { DirectAcknowledgeService } from "@checkstack/notification-backend-api";
import { readAckParams } from "./ack-params";
import type { AcknowledgeActionRegistry } from "./acknowledge-actions";
import { outcomeFromError } from "./interactions-handler";
import { REPLAY_TTL_MS, type InteractionStore } from "./interaction-stores";

const UUID_PATTERN =
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export function createDirectAcknowledge({
  interactions,
  acknowledgeActions,
  rpcClientAsUser,
  logger,
  now = () => new Date(),
}: {
  interactions: InteractionStore;
  acknowledgeActions: AcknowledgeActionRegistry;
  rpcClientAsUser: (args: { userId: string }) => Promise<RpcClient>;
  logger: Logger;
  now?: () => Date;
}): DirectAcknowledgeService {
  /** The stored button of `actionId`, when it was made for this channel and person and still works. */
  const readHandle = async ({
    actionId,
    strategyQualifiedId,
    userId,
    at,
  }: {
    actionId: string;
    strategyQualifiedId: string;
    userId: string;
    at: Date;
  }) => {
    const handle = UUID_PATTERN.test(actionId)
      ? await interactions.getAction({ id: actionId })
      : undefined;
    return handle &&
      handle.strategyQualifiedId === strategyQualifiedId &&
      handle.recipientUserId === userId &&
      handle.expiresAt > at
      ? handle
      : undefined;
  };

  return {
    async isStillNeeded({ actionId, strategyQualifiedId, userId }) {
      try {
        const handle = await readHandle({
          actionId,
          strategyQualifiedId,
          userId,
          at: now(),
        });
        if (!handle) return true;
        const action = acknowledgeActions.get(handle.actionId);
        if (!action?.isStillNeeded) return true;
        const params = await readAckParams({ action, stored: handle });
        return params.ok
          ? await action.isStillNeeded({ params: params.params })
          : true;
      } catch (error) {
        logger.warn(
          `[direct-acknowledge] Could not tell whether ${strategyQualifiedId} is still needed: ${extractErrorMessage(error)}`,
        );
        return true;
      }
    },

    async acknowledge({ actionId, strategyQualifiedId, userId, replayKey }) {
      const at = now();
      try {
        const fresh = await interactions.recordReplay({
          replayKey,
          expiresAt: new Date(at.getTime() + REPLAY_TTL_MS),
        });
        if (!fresh) {
          return {
            status: "already-done",
            message: "This answer was already processed.",
          };
        }
        const handle = await readHandle({
          actionId,
          strategyQualifiedId,
          userId,
          at,
        });
        if (!handle) {
          return {
            status: "expired",
            message: "This button has expired.",
          };
        }
        const action = acknowledgeActions.get(handle.actionId);
        const params = action
          ? await readAckParams({ action, stored: handle })
          : undefined;
        if (!action || !params?.ok) {
          return {
            status: "failed",
            message: "This action is no longer available.",
          };
        }
        try {
          const result = await action.execute({
            params: params.params,
            userId,
            rpcClient: await rpcClientAsUser({ userId: userId }),
            logger,
          });
          return {
            status: result.status,
            message: resolveText(result.message),
          };
        } catch (error) {
          const outcome = outcomeFromError({ error });
          if (outcome.status === "failed") {
            logger.error(
              `[direct-acknowledge] ${handle.actionId} failed for user ${userId}: ${extractErrorMessage(error)}`,
            );
          }
          return outcome;
        }
      } catch (error) {
        logger.error(
          `[direct-acknowledge] Could not process ${strategyQualifiedId} answer: ${extractErrorMessage(error)}`,
        );
        return {
          status: "failed",
          message: "Checkstack could not process that answer.",
        };
      }
    },
  };
}
