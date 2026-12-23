import { createWebhookFetch, postJson, type NotificationInteractionHttpResponse, type NotificationInteractionOutcome, type NotificationStrategyRegistry, validateWebhookUrl } from "@checkstack/notification-backend-api";
import { CHAT_LINK_CLICKER_PARAM } from "@checkstack/notification-common";
import { ORPCError } from "@orpc/server";
import type { RpcClient, VerificationService } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import {
  extractErrorMessage,
  resolveRoute,
  resolveText,
} from "@checkstack/common";
import { notificationRoutes } from "@checkstack/notification-common";
import type { AcknowledgeActionRegistry } from "./acknowledge-actions";
import { REPLAY_TTL_MS, type InteractionStore } from "./interaction-stores";
import { startChatLink, startClickerChatLink } from "./chat-link";
import { teamChannelIdOfRecipient } from "./team-channels";
import type { StrategyService } from "./strategy-service";
import { readAckParams } from "./ack-params";

/** Query parameter the Notifications settings page reads to confirm a link. */
export const LINK_CHANNEL_QUERY_PARAM = "linkChannel";
/** Query parameter naming the clicking chat account of a team channel link. */
export const LINK_CLICKER_QUERY_PARAM = CHAT_LINK_CLICKER_PARAM;

/** Largest interaction body accepted (chat platforms send a few KB). */
export const MAX_INTERACTION_BODY_BYTES = 256 * 1024;

const UUID_PATTERN =
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export interface InteractionsHandlerDeps {
  strategyRegistry: NotificationStrategyRegistry;
  strategyService: StrategyService;
  interactions: InteractionStore;
  acknowledgeActions: AcknowledgeActionRegistry;
  /** Builds an RPC client that acts AS the given (already verified) user. */
  rpcClientAsUser: (args: { userId: string }) => Promise<RpcClient>;
  /** Issues the chat-link code an unlinked click replies with. */
  verification: VerificationService;
  /** Name and email of a Checkstack user (the button's recipient). */
  getUser: (args: {
    userId: string;
  }) => Promise<{ name: string; email?: string } | undefined>;
  logger: Logger;
  getBaseUrl: () => string | undefined;
  now?: () => Date;
  /** Test seam: deliver a strategy's `followUp` (production: SSRF-guarded POST). */
  postFollowUp?: (args: { url: string; body: unknown }) => Promise<void>;
}

/** The absolute URL a user opens in Checkstack to confirm a chat-account link. */
export function buildLinkUrl({
  baseUrl,
  challengeId,
  clicker,
}: {
  baseUrl: string | undefined;
  challengeId: string;
  /** Team channel clicks: the chat account the code is bound to. */
  clicker?: string;
}): string {
  const clickerQuery = clicker
    ? `&${LINK_CLICKER_QUERY_PARAM}=${encodeURIComponent(clicker)}`
    : "";
  const path = `${resolveRoute(notificationRoutes.routes.settings)}?${LINK_CHANNEL_QUERY_PARAM}=${encodeURIComponent(challengeId)}${clickerQuery}`;
  return baseUrl ? `${baseUrl.replace(/\/$/, "")}${path}` : path;
}

function reject(status: number, message: string): Response {
  return new Response(message, { status });
}

function toResponse(response: NotificationInteractionHttpResponse): Response {
  return new Response(response.body, {
    status: response.status,
    headers: response.headers,
  });
}

/**
 * Map a thrown procedure error to the reply a chat user should see. The
 * message never carries the raw error (it may contain internals).
 */
export function outcomeFromError({
  error,
}: {
  error: unknown;
}): NotificationInteractionOutcome {
  if (error instanceof ORPCError) {
    if (error.code === "FORBIDDEN" || error.code === "UNAUTHORIZED") {
      return {
        status: "forbidden",
        message:
          "You are not allowed to do that in Checkstack. Ask a teammate who manages this system.",
      };
    }
    if (error.code === "NOT_FOUND") {
      return {
        status: "failed",
        message: "This item no longer exists in Checkstack.",
      };
    }
  }
  return {
    status: "failed",
    message: "Checkstack could not apply that. Open it in Checkstack instead.",
  };
}

/**
 * HTTP entry point for chat-platform button clicks:
 * `POST /api/notification/interactions/<strategyQualifiedId>`.
 *
 * Order matters for security:
 * 1. the STRATEGY verifies the platform's signature (and timestamp freshness)
 *    before anything else is trusted or stored;
 * 2. the signed delivery is recorded so a replay is a no-op;
 * 3. the clicker (platform user id) is mapped to a Checkstack user through an
 *    identity the user linked while logged in; no mapping -> a link prompt
 *    with a code only the button's recipient can confirm (see `chat-link.ts`);
 * 4. the action runs through an RPC client that acts AS that user, so the
 *    owning plugin's procedure enforces the same access rules and team
 *    inheritance as the UI. There is no service-level shortcut.
 */
export function createInteractionsHandler(
  deps: InteractionsHandlerDeps,
): (req: Request) => Promise<Response> {
  const {
    strategyRegistry,
    strategyService,
    interactions,
    acknowledgeActions,
    rpcClientAsUser,
    verification,
    getUser,
    logger,
    getBaseUrl,
  } = deps;
  const clock = deps.now ?? (() => new Date());

  const postFollowUp =
    deps.postFollowUp ??
    (async ({ url, body }: { url: string; body: unknown }): Promise<void> => {
      if (!url.startsWith("https://")) return;
      const validation = await validateWebhookUrl({ url });
      if (!validation.ok) {
        logger.warn(`[interactions] Blocked follow-up to ${url}: ${validation.error}`);
        return;
      }
      await postJson({
        url,
        body,
        fetchImpl: createWebhookFetch({ logger }),
        serviceName: "interaction follow-up",
        logger,
      });
    });

  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") return reject(405, "Method not allowed");

    // /api/notification/interactions/<qualifiedId>
    const segments = new URL(req.url).pathname.split("/").filter(Boolean);
    const index = segments.indexOf("interactions");
    const qualifiedId =
      index === -1 ? undefined : decodeURIComponent(segments[index + 1] ?? "");
    if (!qualifiedId) return reject(404, "Not found");

    const strategy = strategyRegistry.getStrategy({ qualifiedId: qualifiedId });
    const handler = strategy?.interactions;
    if (!strategy || !handler) return reject(404, "Not found");

    const meta = await strategyService.getStrategyMeta(qualifiedId);
    const strategyConfig = meta.enabled
      ? await strategyService.getStrategyConfig({ strategy })
      : undefined;
    if (!strategyConfig || !handler.isEnabled({ strategyConfig })) {
      return reject(404, "Not found");
    }

    const declaredLength = Number(req.headers.get("content-length") ?? 0);
    if (declaredLength > MAX_INTERACTION_BODY_BYTES) {
      return reject(413, "Payload too large");
    }
    const rawBody = await req.text();
    if (rawBody.length > MAX_INTERACTION_BODY_BYTES) {
      return reject(413, "Payload too large");
    }

    const now = clock();
    const parsed = await handler.handle({
      request: {
        method: req.method,
        url: req.url,
        headers: req.headers,
        rawBody,
      },
      strategyConfig,
      now,
      logger,
    });

    if (parsed.kind === "respond") return toResponse(parsed.response);

    const finish = (outcome: NotificationInteractionOutcome): Response => {
      const response = parsed.reply(outcome);
      if (response.followUp) {
        void postFollowUp(response.followUp).catch((error) =>
          logger.warn(
            `[interactions] Follow-up failed: ${extractErrorMessage(error)}`,
          ),
        );
      }
      return toResponse(response);
    };

    try {
      // A replayed (already seen) signed delivery changes nothing.
      const fresh = await interactions.recordReplay({
        replayKey: parsed.replayKey,
        expiresAt: new Date(now.getTime() + REPLAY_TTL_MS),
      });
      if (!fresh) {
        return finish({
          status: "already-done",
          message: "This click was already processed.",
        });
      }

      const handle = UUID_PATTERN.test(parsed.actionId)
        ? await interactions.getAction({ id: parsed.actionId })
        : undefined;
      if (!handle || handle.strategyQualifiedId !== qualifiedId || handle.expiresAt <= now) {
        return finish({
          status: "expired",
          message: "This button has expired. Open the incident in Checkstack.",
        });
      }

      const identity = await interactions.findIdentity({
        strategyQualifiedId: qualifiedId,
        externalUserId: parsed.actor.externalUserId,
      });
      if (!identity && teamChannelIdOfRecipient(handle.recipientUserId) !== undefined) {
        // A team channel button: no single recipient. If someone signed in
        // already claimed this chat account from an earlier click's link, the
        // code is bound to THEM and the reply names them, so the chat account
        // sees whom it would act as and only that user can redeem the code.
        const claimedBy = await interactions.takeChatLinkClaim({
          strategyQualifiedId: qualifiedId,
          externalUserId: parsed.actor.externalUserId,
          now,
        });
        const claimant = claimedBy ? await getUser({ userId: claimedBy }) : undefined;
        if (claimedBy && claimant) {
          let linkUrl = "";
          const started = await startChatLink({
            verification,
            recipient: { userId: claimedBy, ...claimant },
            channelName: resolveText(strategy.label),
            actor: parsed.actor,
            strategyId: qualifiedId,
            claimed: true,
            buildLinkUrl: ({ challengeId }) => {
              linkUrl = buildLinkUrl({ baseUrl: getBaseUrl(), challengeId });
              return linkUrl;
            },
          });
          if (!started.ok) {
            return finish({ status: "failed", message: started.message });
          }
          return finish({ status: "unlinked", message: started.message, linkUrl });
        }
        // Nobody claimed it yet: a link (no code) for the clicker to open
        // signed in and claim the account.
        let linkUrl = "";
        const started = await startClickerChatLink({
          verification,
          channelName: resolveText(strategy.label),
          actor: parsed.actor,
          strategyId: qualifiedId,
          buildLinkUrl: ({ challengeId, clicker }) => {
            linkUrl = buildLinkUrl({ baseUrl: getBaseUrl(), challengeId, clicker });
            return linkUrl;
          },
        });
        if (!started.ok) {
          return finish({ status: "failed", message: started.message });
        }
        return finish({ status: "unlinked", message: started.message, linkUrl });
      }
      if (!identity) {
        // The button was minted for ONE recipient; only they may adopt the
        // clicking chat account, with the code this private reply shows.
        const recipient = await getUser({ userId: handle.recipientUserId });
        if (!recipient) {
          return finish({
            status: "expired",
            message: "This button has expired. Open the incident in Checkstack.",
          });
        }
        const started = await startChatLink({
          verification,
          recipient: { userId: handle.recipientUserId, ...recipient },
          channelName: resolveText(strategy.label),
          actor: parsed.actor,
          strategyId: qualifiedId,
          buildLinkUrl: ({ challengeId }) =>
            buildLinkUrl({ baseUrl: getBaseUrl(), challengeId }),
        });
        if (!started.ok) {
          return finish({ status: "failed", message: started.message });
        }
        return finish({
          status: "unlinked",
          message: started.message,
          linkUrl: buildLinkUrl({
            baseUrl: getBaseUrl(),
            challengeId: started.challengeId,
          }),
        });
      }

      const action = acknowledgeActions.get(handle.actionId);
      const params = action
        ? await readAckParams({ action, stored: handle })
        : undefined;
      if (!action || !params?.ok) {
        return finish({
          status: "failed",
          message: "This action is no longer available.",
        });
      }

      try {
        const result = await action.execute({
          params: params.params,
          userId: identity.userId,
          rpcClient: await rpcClientAsUser({ userId: identity.userId }),
          logger,
        });
        return finish({ status: result.status, message: resolveText(result.message) });
      } catch (error) {
        const outcome = outcomeFromError({ error });
        if (outcome.status === "failed") {
          logger.error(
            `[interactions] ${handle.actionId} failed for user ${identity.userId}: ${extractErrorMessage(error)}`,
          );
        }
        return finish(outcome);
      }
    } catch (error) {
      logger.error(
        `[interactions] Could not process ${qualifiedId} click: ${extractErrorMessage(error)}`,
      );
      return finish({
        status: "failed",
        message: "Checkstack could not process that click. Try again in a moment.",
      });
    }
  };
}
