/**
 * Posting to a Microsoft Teams channel through a Teams workflow.
 *
 * Microsoft Graph does not let an app registration post channel messages on its
 * own: `ChannelMessage.Send` exists only for a signed-in person, and the one
 * application permission is for importing old messages. A workflow with the
 * trigger "When a Teams webhook request is received" is the supported way for a
 * service: Teams gives it a URL, and a card sent there appears in the channel
 * the workflow was made for. The URL carries its own signature, so it is a
 * credential and never logged.
 */
import {
  createGuardedFetch,
  withBoundedBody,
  DEFAULT_EGRESS_DENY_CIDRS,
  parseRetryAfter,
  type GuardedLookupFn,
} from "@checkstack/backend-api";
import { extractErrorMessage, type Logger } from "@checkstack/common";

const REQUEST_TIMEOUT_MS = 10_000;

/** Test seams; production uses system DNS and the guarded transport. */
export interface TeamsTransport {
  fetchImpl?: typeof fetch;
  lookupFn?: GuardedLookupFn;
}

export type AdaptiveCard = Record<string, unknown>;

export type TeamsSendResult =
  | { success: true }
  | { success: false; error: string; retryAfterMs?: number };

export const MISSING_WEBHOOK_URL =
  "This Teams connection has no workflow URL. Create a webhook workflow for the channel in Teams and enter its URL in the connection. Connections made with an app registration need this once, because Microsoft does not let such an app post messages.";

/** Why nothing can be posted to `webhookUrl`, or undefined when it looks right. */
function webhookUrlProblem(webhookUrl: string): string | undefined {
  if (webhookUrl.trim() === "") return MISSING_WEBHOOK_URL;
  const url = URL.canParse(webhookUrl) ? new URL(webhookUrl) : undefined;
  return url?.protocol === "https:"
    ? undefined
    : "The workflow URL of this Teams connection must be a full address that starts with https://.";
}

export function buildAdaptiveCard({
  title,
  body,
}: {
  title?: string;
  body: string;
}): AdaptiveCard {
  return {
    type: "AdaptiveCard",
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    version: "1.4",
    body: [
      ...(title
        ? [{ type: "TextBlock", text: title, weight: "bolder", size: "large", wrap: true }]
        : []),
      { type: "TextBlock", text: body, wrap: true },
    ],
  };
}

/** The body a Teams webhook workflow expects. Shared by `execute` and `dryRun`. */
export function buildWorkflowMessage({ card }: { card: AdaptiveCard }): Record<string, unknown> {
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: card,
      },
    ],
  };
}

/** Hand one card to the workflow behind `webhookUrl`. Never throws. */
export async function postTeamsCard({
  webhookUrl,
  card,
  logger,
  transport = {},
}: {
  webhookUrl: string;
  card: AdaptiveCard;
  logger: Logger;
  transport?: TeamsTransport;
}): Promise<TeamsSendResult> {
  const problem = webhookUrlProblem(webhookUrl);
  if (problem !== undefined) return { success: false, error: problem };
  try {
    const guardedFetch = createGuardedFetch({
      logger,
      denyCidrs: DEFAULT_EGRESS_DENY_CIDRS,
      ...transport,
    });
    const answer = await guardedFetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildWorkflowMessage({ card })),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const response = withBoundedBody({ response: answer, maxBytes: 64 * 1024 });
    if (response.ok) return { success: true };
    const text = await response.text();
    return {
      success: false,
      error: `Teams answered ${response.status}: ${text.slice(0, 200)}`,
      ...(response.status === 429
        ? { retryAfterMs: parseRetryAfter({ headers: response.headers, nowMs: Date.now() }) }
        : {}),
    };
  } catch (error) {
    return { success: false, error: extractErrorMessage(error, "Unknown error") };
  }
}
