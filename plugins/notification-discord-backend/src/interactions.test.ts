import { type NotificationInteractionRequest } from "@checkstack/notification-backend-api";
import { describe, it, expect } from "bun:test";
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import {
  discordInteractionHandler,
  verifyDiscordSignature,
} from "./interactions";

const NOW = new Date("2026-01-01T12:00:00Z");
const NOW_SECONDS = String(Math.floor(NOW.getTime() / 1000));
const logger = {
  info: () => {},
  error: () => {},
  warn: () => {},
  debug: () => {},
};

function newKeyPair(): { publicKeyHex: string; privateKey: KeyObject } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const der = publicKey.export({ format: "der", type: "spki" });
  return { publicKeyHex: der.subarray(der.length - 32).toString("hex"), privateKey };
}

const keys = newKeyPair();

function signedRequest({
  body,
  timestamp = NOW_SECONDS,
  privateKey = keys.privateKey,
}: {
  body: unknown;
  timestamp?: string;
  privateKey?: KeyObject;
}): NotificationInteractionRequest {
  const rawBody = typeof body === "string" ? body : JSON.stringify(body);
  const signature = sign(null, Buffer.from(timestamp + rawBody), privateKey).toString("hex");
  return {
    method: "POST",
    url: "https://checkstack.example/api/notification/interactions/notification-discord.discord",
    headers: new Headers({
      "x-signature-ed25519": signature,
      "x-signature-timestamp": timestamp,
    }),
    rawBody,
  };
}

const handle = (request: NotificationInteractionRequest, publicKey = keys.publicKeyHex) =>
  discordInteractionHandler.handle({
    request,
    strategyConfig: { publicKey },
    now: NOW,
    logger,
  });

const clickBody = {
  id: "999",
  type: 3,
  data: { custom_id: "ack:11111111-1111-4111-8111-111111111111" },
  member: { user: { id: "42", username: "ada", global_name: "Ada L" } },
};

describe("discord interactions", () => {
  it("reports enabled only with a public key", () => {
    expect(discordInteractionHandler.isEnabled({ strategyConfig: {} })).toBe(false);
    expect(
      discordInteractionHandler.isEnabled({ strategyConfig: { publicKey: keys.publicKeyHex } }),
    ).toBe(true);
  });

  it("verifies a good signature and rejects tampering and wrong keys", () => {
    const request = signedRequest({ body: clickBody });
    const args = {
      publicKeyHex: keys.publicKeyHex,
      signatureHex: request.headers.get("x-signature-ed25519")!,
      timestamp: NOW_SECONDS,
      rawBody: request.rawBody,
    };
    expect(verifyDiscordSignature(args)).toBe(true);
    expect(verifyDiscordSignature({ ...args, rawBody: `${args.rawBody} ` })).toBe(false);
    expect(verifyDiscordSignature({ ...args, timestamp: "1" })).toBe(false);
    expect(
      verifyDiscordSignature({ ...args, publicKeyHex: newKeyPair().publicKeyHex }),
    ).toBe(false);
  });

  it("returns false (never throws) for malformed hex", () => {
    const base = { timestamp: "1", rawBody: "{}" };
    expect(verifyDiscordSignature({ ...base, publicKeyHex: "zz", signatureHex: "00" })).toBe(false);
    expect(
      verifyDiscordSignature({
        ...base,
        publicKeyHex: keys.publicKeyHex,
        signatureHex: "nothex".repeat(30),
      }),
    ).toBe(false);
    expect(
      verifyDiscordSignature({ ...base, publicKeyHex: "0".repeat(64), signatureHex: "0".repeat(128) }),
    ).toBe(false);
  });

  it("answers a signed PING with PONG", async () => {
    const result = await handle(signedRequest({ body: { id: "1", type: 1 } }));
    expect(result).toMatchObject({
      kind: "respond",
      response: { status: 200, body: JSON.stringify({ type: 1 }) },
    });
  });

  it("parses an Acknowledge click into an action with the clicker identity", async () => {
    const result = await handle(signedRequest({ body: clickBody }));
    if (result.kind !== "acknowledge") throw new Error("expected acknowledge");
    expect(result.actionId).toBe("11111111-1111-4111-8111-111111111111");
    expect(result.actor).toEqual({ externalUserId: "42", displayName: "Ada L" });
    expect(result.replayKey).toBe("discord:999");
  });

  it("falls back to the DM `user` field", async () => {
    const result = await handle(
      signedRequest({
        body: { ...clickBody, member: undefined, user: { id: "7", username: "bob" } },
      }),
    );
    if (result.kind !== "acknowledge") throw new Error("expected acknowledge");
    expect(result.actor).toEqual({ externalUserId: "7", displayName: "bob" });
  });

  it("replies with an ephemeral message", async () => {
    const result = await handle(signedRequest({ body: clickBody }));
    if (result.kind !== "acknowledge") throw new Error("expected acknowledge");
    const reply = result.reply({
      status: "unlinked",
      message: "Link your account:",
      linkUrl: "https://checkstack.example/link",
    });
    expect(reply.status).toBe(200);
    const body = JSON.parse(reply.body) as { type: number; data: { content: string; flags: number } };
    expect(body.type).toBe(4);
    expect(body.data.flags).toBe(64);
    expect(body.data.content).toContain("https://checkstack.example/link");
  });

  it("rejects a tampered body", async () => {
    const request = signedRequest({ body: clickBody });
    const result = await handle({ ...request, rawBody: request.rawBody.replace("42", "43") });
    expect(result).toMatchObject({ kind: "respond", response: { status: 401 } });
  });

  it("rejects a signature from another key", async () => {
    const result = await handle(signedRequest({ body: clickBody, privateKey: newKeyPair().privateKey }));
    expect(result).toMatchObject({ kind: "respond", response: { status: 401 } });
  });

  it("rejects a stale but validly signed request", async () => {
    const stale = String(Math.floor(NOW.getTime() / 1000) - 301);
    const result = await handle(signedRequest({ body: clickBody, timestamp: stale }));
    expect(result).toMatchObject({ kind: "respond", response: { status: 401 } });
  });

  it("rejects missing headers and an unconfigured key", async () => {
    const request = signedRequest({ body: clickBody });
    expect(
      await handle({ ...request, headers: new Headers() }),
    ).toMatchObject({ kind: "respond", response: { status: 401 } });
    expect(
      await discordInteractionHandler.handle({
        request,
        strategyConfig: {},
        now: NOW,
        logger,
      }),
    ).toMatchObject({ kind: "respond", response: { status: 401 } });
  });

  it("returns 400 for a signed but malformed body", async () => {
    expect(await handle(signedRequest({ body: "{nope" }))).toMatchObject({
      kind: "respond",
      response: { status: 400 },
    });
    expect(await handle(signedRequest({ body: { foo: 1 } }))).toMatchObject({
      kind: "respond",
      response: { status: 400 },
    });
  });

  it("ignores components that are not ours", async () => {
    const result = await handle(
      signedRequest({ body: { ...clickBody, data: { custom_id: "other" } } }),
    );
    expect(result).toMatchObject({ kind: "respond", response: { status: 200 } });
  });
});
