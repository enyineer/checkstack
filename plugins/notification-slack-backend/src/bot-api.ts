import { z } from "zod";
import type { Logger } from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";

const slackApiResponseSchema = z.object({
  ok: z.boolean(),
  ts: z.string().optional(),
  channel: z.string().optional(),
  error: z.string().optional(),
});

export type SlackApiResult =
  | { ok: true; ts?: string; channel?: string }
  | { ok: false; error: string };

/**
 * Call a Slack Web API method (`chat.postMessage`, `reactions.add`) with a bot
 * token. Slack answers HTTP 200 even for failures; the verdict is `ok` in the
 * JSON body, so this maps it to a result instead of throwing.
 */
export async function callSlackApi({
  method,
  token,
  body,
  fetchImpl = globalThis.fetch,
  logger,
}: {
  method: string;
  token: string;
  body: Record<string, unknown>;
  fetchImpl?: typeof fetch;
  logger: Logger;
}): Promise<SlackApiResult> {
  try {
    const response = await fetchImpl(`https://slack.com/api/${method}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      return { ok: false, error: `Slack API ${method} failed: HTTP ${response.status}` };
    }
    const parsed = slackApiResponseSchema.safeParse(await response.json());
    if (!parsed.success) {
      return { ok: false, error: `Slack API ${method} returned an unexpected response` };
    }
    return parsed.data.ok
      ? { ok: true, ts: parsed.data.ts, channel: parsed.data.channel }
      : { ok: false, error: parsed.data.error ?? "unknown_error" };
  } catch (error) {
    const message = extractErrorMessage(error, `Unknown Slack ${method} error`);
    logger.error(`Slack API ${method} request error`, { error: message });
    return { ok: false, error: `Slack API ${method} failed: ${message}` };
  }
}

/** Slack errors meaning "the thread root or channel is gone": start a new thread. */
export const SLACK_THREAD_GONE_ERRORS: ReadonlySet<string> = new Set([
  "thread_not_found",
  "message_not_found",
  "cant_reply_to_message",
  "channel_not_found",
  "is_archived",
]);
