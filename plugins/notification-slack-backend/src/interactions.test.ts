import { type NotificationInteractionRequest } from "@checkstack/notification-backend-api";
import { describe, it, expect } from "bun:test";
import {
  slackInteractionHandler,
  computeSlackSignature,
  SLACK_ACK_ACTION_ID,
} from "./interactions";

const SECRET = "8f742231b10e8888abcd99yyyzzz85a5";
const NOW = new Date("2026-01-01T12:00:00Z");
const NOW_SECONDS = String(Math.floor(NOW.getTime() / 1000));
const logger = {
  info: () => {},
  error: () => {},
  warn: () => {},
  debug: () => {},
};

function payloadBody({
  actionId = "11111111-1111-4111-8111-111111111111",
  action = SLACK_ACK_ACTION_ID,
  type = "block_actions",
  responseUrl = "https://hooks.slack.com/actions/T1/2/abc",
}: {
  actionId?: string;
  action?: string;
  type?: string;
  responseUrl?: string;
} = {}): string {
  return new URLSearchParams({
    payload: JSON.stringify({
      type,
      user: { id: "U123", username: "ada" },
      response_url: responseUrl,
      actions: [{ action_id: action, value: actionId }],
    }),
  }).toString();
}

function signed({
  rawBody,
  timestamp = NOW_SECONDS,
  secret = SECRET,
}: {
  rawBody: string;
  timestamp?: string;
  secret?: string;
}): NotificationInteractionRequest {
  return {
    method: "POST",
    url: "https://checkstack.example/api/notification/interactions/notification-slack.slack",
    headers: new Headers({
      "x-slack-request-timestamp": timestamp,
      "x-slack-signature": computeSlackSignature({
        signingSecret: secret,
        timestamp,
        rawBody,
      }),
    }),
    rawBody,
  };
}

const handle = (request: NotificationInteractionRequest, secret?: string) =>
  slackInteractionHandler.handle({
    request,
    strategyConfig: { signingSecret: secret ?? SECRET },
    now: NOW,
    logger,
  });

describe("slack interactions", () => {
  it("matches Slack's documented signing example", () => {
    // From Slack's "Verifying requests" docs.
    expect(
      computeSlackSignature({
        signingSecret: "8f742231b10e8888abcd99yyyzzz85a5",
        timestamp: "1531420618",
        rawBody:
          "token=xyzz0WbapA4vBCDEFasx0q6G&team_id=T1DC2JH3J&team_domain=testteamnow&channel_id=G8PSS9T3V&channel_name=foobar&user_id=U2CERLKJA&user_name=roadrunner&command=%2Fwebhook-collect&text=&response_url=https%3A%2F%2Fhooks.slack.com%2Fcommands%2FT1DC2JH3J%2F397700885554%2F96rGlfmibIGlgcZRskXaIFfN&trigger_id=398738663015.47445629121.803a0bc887a14d10d2c447fce8b6703c",
      }),
    ).toBe(
      "v0=a2114d57b48eac39b9ad189dd8316235a7b4a8d21a10bd27519666489c69b503",
    );
  });

  it("reports enabled only when a signing secret is configured", () => {
    expect(slackInteractionHandler.isEnabled({ strategyConfig: {} })).toBe(false);
    expect(
      slackInteractionHandler.isEnabled({ strategyConfig: { signingSecret: "s" } }),
    ).toBe(true);
  });

  it("parses a signed acknowledge click", async () => {
    const result = await handle(signed({ rawBody: payloadBody() }));
    expect(result.kind).toBe("acknowledge");
    if (result.kind !== "acknowledge") return;
    expect(result.actionId).toBe("11111111-1111-4111-8111-111111111111");
    expect(result.actor).toEqual({ externalUserId: "U123", displayName: "ada" });
    expect(result.replayKey.startsWith(`slack:${NOW_SECONDS}:v0=`)).toBe(true);
  });

  it("answers with an ephemeral follow-up to response_url", async () => {
    const result = await handle(signed({ rawBody: payloadBody() }));
    if (result.kind !== "acknowledge") throw new Error("expected acknowledge");
    const reply = result.reply({ status: "done", message: "Acknowledged." });
    expect(reply.status).toBe(200);
    expect(reply.body).toBe("{}");
    expect(reply.followUp).toEqual({
      url: "https://hooks.slack.com/actions/T1/2/abc",
      body: {
        response_type: "ephemeral",
        replace_original: false,
        text: "Acknowledged.",
      },
    });
    const unlinked = result.reply({
      status: "unlinked",
      message: "Link your account:",
      linkUrl: "https://checkstack.example/link",
    });
    expect(JSON.stringify(unlinked.followUp?.body)).toContain(
      "https://checkstack.example/link",
    );
  });

  it("drops a non-https response_url", async () => {
    const result = await handle(
      signed({ rawBody: payloadBody({ responseUrl: "http://169.254.169.254/x" }) }),
    );
    if (result.kind !== "acknowledge") throw new Error("expected acknowledge");
    expect(result.reply({ status: "done", message: "ok" }).followUp).toBeUndefined();
  });

  it("rejects a tampered body with 401", async () => {
    const request = signed({ rawBody: payloadBody() });
    const result = await handle({ ...request, rawBody: payloadBody({ actionId: "evil" }) });
    expect(result).toMatchObject({ kind: "respond", response: { status: 401 } });
  });

  it("rejects the wrong signing secret", async () => {
    const result = await handle(signed({ rawBody: payloadBody(), secret: "other" }));
    expect(result).toMatchObject({ kind: "respond", response: { status: 401 } });
  });

  it("rejects a stale timestamp even with a valid signature", async () => {
    const stale = String(Math.floor(NOW.getTime() / 1000) - 301);
    const result = await handle(signed({ rawBody: payloadBody(), timestamp: stale }));
    expect(result).toMatchObject({ kind: "respond", response: { status: 401 } });
  });

  it("rejects missing signature headers", async () => {
    const result = await handle({
      method: "POST",
      url: "https://x",
      headers: new Headers(),
      rawBody: payloadBody(),
    });
    expect(result).toMatchObject({ kind: "respond", response: { status: 401 } });
  });

  it("rejects everything when no signing secret is configured", async () => {
    const result = await slackInteractionHandler.handle({
      request: signed({ rawBody: payloadBody() }),
      strategyConfig: {},
      now: NOW,
      logger,
    });
    expect(result).toMatchObject({ kind: "respond", response: { status: 401 } });
  });

  it("returns 400 for a validly signed but malformed payload", async () => {
    const result = await handle(
      signed({ rawBody: new URLSearchParams({ payload: "{not json" }).toString() }),
    );
    expect(result).toMatchObject({ kind: "respond", response: { status: 400 } });
    const missing = await handle(signed({ rawBody: "a=b" }));
    expect(missing).toMatchObject({ kind: "respond", response: { status: 400 } });
  });

  it("ignores other buttons and payload types with an empty 200", async () => {
    const other = await handle(
      signed({ rawBody: payloadBody({ action: "notification_action" }) }),
    );
    expect(other).toMatchObject({ kind: "respond", response: { status: 200 } });
    const view = await handle(signed({ rawBody: payloadBody({ type: "view_submission" }) }));
    expect(view).toMatchObject({ kind: "respond", response: { status: 200 } });
  });
});
