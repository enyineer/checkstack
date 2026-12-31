import { egressErrorText, type Logger } from "@checkstack/common";
import { z } from "zod";
import {
  parseRetryAfter,
  boundedFetch,
} from "@checkstack/backend-api";
import {
  failureOfStatus,
  type NotificationFailureKind,
} from "@checkstack/notification-backend-api";

const slackApiResponseSchema = z.object({
  ok: z.boolean(),
  ts: z.string().optional(),
  channel: z.string().optional(),
  error: z.string().optional(),
});

/** Slack's own error codes that a later call can get past; the rest name a wrong setup. */
const SLACK_TRANSIENT_ERRORS: ReadonlySet<string> = new Set([
  "ratelimited",
  "internal_error",
  "fatal_error",
  "service_unavailable",
  "request_timeout",
  "team_added_to_org",
  "",
]);

export type SlackApiResult =
  | { ok: true; ts?: string; channel?: string }
  | {
      ok: false;
      error: string;
      failure: NotificationFailureKind;
      retryAfterMs?: number;
    };

/**
 * Call a Slack Web API method (`chat.postMessage`, `reactions.add`) with a bot
 * token. Slack answers HTTP 200 even for failures; the verdict is `ok` in the
 * JSON body, so this maps it to a result instead of throwing.
 */
export async function callSlackApi({
  method,
  token,
  body,
  fetchImpl = boundedFetch,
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
      return {
        ok: false,
        error: `Slack API ${method} failed: HTTP ${response.status}`,
        failure: failureOfStatus({ status: response.status }),
        ...(response.status === 429
          ? { retryAfterMs: parseRetryAfter({ headers: response.headers, nowMs: Date.now() }) }
          : {}),
      };
    }
    const parsed = slackApiResponseSchema.safeParse(await response.json());
    if (!parsed.success) {
      return { ok: false, failure: "retryable", error: `Slack API ${method} returned an unexpected response` };
    }
    return parsed.data.ok
      ? { ok: true, ts: parsed.data.ts, channel: parsed.data.channel }
      : {
          ok: false,
          error: parsed.data.error ?? "unknown_error",
          failure: SLACK_TRANSIENT_ERRORS.has(parsed.data.error ?? "")
            ? "retryable"
            : "permanent",
          // Slack can also report the limit as `ratelimited` in a 200 body.
          ...(parsed.data.error === "ratelimited"
            ? { retryAfterMs: parseRetryAfter({ headers: response.headers, nowMs: Date.now() }) }
            : {}),
        };
  } catch (error) {
    const message = egressErrorText({ error });
    logger.error(`Slack API ${method} request error`, { error: message });
    return { ok: false, failure: "retryable", error: `Slack API ${method} failed: ${message}` };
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

const slackChannelSchema = z.object({
  id: z.string(),
  name: z.string(),
  is_private: z.boolean().optional(),
  is_member: z.boolean().optional(),
  is_archived: z.boolean().optional(),
});
export type SlackChannel = z.infer<typeof slackChannelSchema>;

const slackChannelPageSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  channels: z.array(slackChannelSchema).optional(),
  response_metadata: z.object({ next_cursor: z.string().optional() }).optional(),
});

/** Pages read at most per search (200 channels each). */
export const SLACK_CHANNEL_LIST_MAX_PAGES = 10;

/**
 * Every channel the bot can see (`conversations.list`, needs `channels:read`
 * and, for private channels, `groups:read`), paginated up to
 * {@link SLACK_CHANNEL_LIST_MAX_PAGES} pages. Throws on a Slack error so the
 * caller can report it; never returns a credential.
 */
export async function listSlackChannels({
  token,
  fetchImpl = boundedFetch,
}: {
  token: string;
  fetchImpl?: typeof fetch;
}): Promise<SlackChannel[]> {
  const channels: SlackChannel[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < SLACK_CHANNEL_LIST_MAX_PAGES; page++) {
    const params = new URLSearchParams({
      types: "public_channel,private_channel",
      exclude_archived: "true",
      limit: "200",
      ...(cursor ? { cursor } : {}),
    });
    const response = await fetchImpl(`https://slack.com/api/conversations.list?${params}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Slack conversations.list failed: HTTP ${response.status}`);
    const parsed = slackChannelPageSchema.safeParse(await response.json());
    if (!parsed.success) throw new Error("Slack conversations.list returned an unexpected response");
    if (!parsed.data.ok) {
      throw new Error(`Slack conversations.list failed: ${parsed.data.error ?? "unknown_error"}`);
    }
    channels.push(...(parsed.data.channels ?? []));
    cursor = parsed.data.response_metadata?.next_cursor || undefined;
    if (!cursor) break;
  }
  return channels;
}

/** Most options a destination search returns. */
export const SLACK_CHANNEL_OPTIONS_MAX = 50;

/**
 * Picker options for a query: matching, non-archived channels, the ones the
 * bot is in first (it can only post where it is a member, or in public
 * channels with `chat:write.public`). Only the channel id is filled in.
 */
export function slackChannelOptions({
  channels,
  query,
}: {
  channels: SlackChannel[];
  query: string;
}): Array<{ address: { channelId: string }; label: string; description?: string }> {
  const needle = query.trim().replace(/^#/, "").toLowerCase();
  return channels
    .filter((channel) => !channel.is_archived)
    .filter((channel) => needle === "" || channel.name.toLowerCase().includes(needle))
    .toSorted(
      (a, b) =>
        Number(b.is_member ?? false) - Number(a.is_member ?? false) ||
        a.name.localeCompare(b.name),
    )
    .slice(0, SLACK_CHANNEL_OPTIONS_MAX)
    .map((channel) => {
      const notes = [
        channel.is_private ? "private" : undefined,
        channel.is_member === false ? "invite the bot to the channel first" : undefined,
      ].filter((note): note is string => note !== undefined);
      return {
        address: { channelId: channel.id },
        label: `#${channel.name}`,
        ...(notes.length > 0 ? { description: notes.join(", ") } : {}),
      };
    });
}
