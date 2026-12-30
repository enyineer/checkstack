import {
  parseRetryAfter,
  boundedFetch,
} from "@checkstack/backend-api";
import { egressErrorText, type Logger } from "@checkstack/common";
import {
  failureOfStatus,
  readErrorText,
  type NotificationDeliveryResult,
} from "@checkstack/notification-backend-api";
import { z } from "zod";

/**
 * Messages people in Microsoft Teams as a bot (Bot Framework REST API). The app
 * registration of the channel is the bot: it signs in with its own client
 * secret, opens the 1:1 conversation with a person (named by their Microsoft
 * Entra object id) and posts to it. Teams answers 403 until the bot's Teams app
 * is installed for that person.
 */

const LOGIN_BASE = "https://login.microsoftonline.com";
/** The Bot Framework endpoint for Teams that serves every region. */
const TEAMS_SERVICE_BASE = "https://smba.trafficmanager.net/teams/v3";
const BOT_SCOPE = "https://api.botframework.com/.default";
const REQUEST_TIMEOUT_MS = 10_000;

const tokenResponseSchema = z.object({ access_token: z.string().min(1) });
const resourceResponseSchema = z.object({ id: z.string().min(1) });
const tenantClaimSchema = z.object({ tid: z.string().min(1) });

/** The claims of a token received straight from Microsoft; undefined when unreadable. */
export function readTokenClaims({ token }: { token: unknown }): unknown {
  if (typeof token !== "string") return undefined;
  const parts = token.split(".");
  if (parts.length !== 3) return undefined;
  try {
    return JSON.parse(Buffer.from(parts[1] ?? "", "base64url").toString());
  } catch {
    return undefined;
  }
}

type CallResult<T> =
  | { ok: true; data: T }
  | { ok: false; result: NotificationDeliveryResult };

export interface TeamsBotCredentials {
  tenantId: string;
  clientId: string;
  clientSecret: string;
}

/** Send one Adaptive Card to a person. Never throws. */
export async function sendCardToUser({
  credentials,
  userObjectId,
  card,
  summary,
  logger,
}: {
  credentials: TeamsBotCredentials;
  /** The person's Microsoft Entra object id. */
  userObjectId: string;
  card: object;
  /** What the Teams notification banner shows; a card alone shows none. */
  summary: string;
  logger: Logger;
}): Promise<NotificationDeliveryResult> {
  const call = async <T>({
    what,
    url,
    init,
    schema,
    describeStatus = {},
  }: {
    what: string;
    url: string;
    init: RequestInit;
    schema: z.ZodType<T>;
    /** Words an admin can act on, for the statuses that have one known cause. */
    describeStatus?: Record<number, string>;
  }): Promise<CallResult<T>> => {
    try {
      const response = await boundedFetch(url, {
        ...init,
        method: "POST",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        const errorText = await readErrorText({ response });
        logger.error(`Microsoft Teams: ${what} failed`, {
          status: response.status,
          error: errorText.slice(0, 500),
        });
        return {
          ok: false,
          result: {
            ok: false,
            failure: failureOfStatus({ status: response.status }),
            error: `${describeStatus[response.status] ?? `Microsoft Teams: ${what} failed`} (${response.status})`,
            ...(response.status === 429
              ? {
                  retryAfterMs: parseRetryAfter({
                    headers: response.headers,
                    body: errorText,
                    nowMs: Date.now(),
                  }),
                }
              : {}),
          },
        };
      }
      const parsed = schema.safeParse(await response.json().catch(() => {}));
      return parsed.success
        ? { ok: true, data: parsed.data }
        : {
            ok: false,
            result: {
              ok: false,
              failure: "retryable",
              error: `Microsoft Teams: ${what} returned an unexpected answer`,
            },
          };
    } catch (error) {
      const message = egressErrorText({ error });
      logger.error(`Microsoft Teams: ${what} failed`, { error: message });
      return {
        ok: false,
        result: {
          ok: false,
          failure: "retryable",
          error: `Microsoft Teams: ${what} failed: ${message}`,
        },
      };
    }
  };

  const wrongCredentials =
    "Microsoft refused the sign-in of the app. Check the tenant ID, client ID and client secret";
  const token = await call({
    what: "signing in",
    url: `${LOGIN_BASE}/${encodeURIComponent(credentials.tenantId)}/oauth2/v2.0/token`,
    init: {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
        scope: BOT_SCOPE,
      }),
    },
    schema: tokenResponseSchema,
    describeStatus: { 400: wrongCredentials, 401: wrongCredentials },
  });
  if (!token.ok) return token.result;

  // Teams wants the tenant's id, while the setting also takes a domain name.
  // The app's own token names the tenant it was issued for.
  const claims = tenantClaimSchema.safeParse(
    readTokenClaims({ token: token.data.access_token }),
  );
  const tenantId = claims.success ? claims.data.tid : credentials.tenantId;

  const headers = {
    Authorization: `Bearer ${token.data.access_token}`,
    "Content-Type": "application/json",
  };
  const describeStatus = {
    401: "Teams does not accept the app as a bot. Check that an Azure Bot uses this client ID and has the Teams channel",
    403: "The Checkstack app is not installed for this person in Microsoft Teams",
  };

  // Asking again for the conversation with the same person returns the same one.
  const conversation = await call({
    what: "opening the chat",
    url: `${TEAMS_SERVICE_BASE}/conversations`,
    init: {
      headers,
      body: JSON.stringify({
        bot: { id: `28:${credentials.clientId}` },
        members: [{ id: userObjectId }],
        isGroup: false,
        tenantId,
        channelData: { tenant: { id: tenantId } },
      }),
    },
    schema: resourceResponseSchema,
    describeStatus,
  });
  if (!conversation.ok) return conversation.result;

  const activity = await call({
    what: "sending the message",
    url: `${TEAMS_SERVICE_BASE}/conversations/${encodeURIComponent(conversation.data.id)}/activities`,
    init: {
      headers,
      body: JSON.stringify({
        type: "message",
        summary,
        attachments: [
          { contentType: "application/vnd.microsoft.card.adaptive", content: card },
        ],
      }),
    },
    schema: resourceResponseSchema,
    describeStatus,
  });
  return activity.ok ? { ok: true, externalId: activity.data.id } : activity.result;
}
