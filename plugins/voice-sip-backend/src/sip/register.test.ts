import { afterEach, describe, expect, it } from "bun:test";
import {
  startFakeTrunk,
  type FakeTrunk,
  type ReplyArgs,
} from "../test-support/fake-trunk";
import { SipEndpoint } from "./endpoint";
import { getHeader, type SipRequest } from "./message";
import { refreshDelayMs, SipRegistration } from "./register";

const trunks: FakeTrunk[] = [];
const endpoints: SipEndpoint[] = [];
afterEach(async () => {
  for (const endpoint of endpoints.splice(0)) endpoint.close();
  for (const started of trunks.splice(0)) await started.stop();
});

const challenge: ReplyArgs = {
  status: 401,
  headers: [
    { name: "www-authenticate", value: 'Digest realm="r", nonce="n"' },
  ],
};
const tooBrief = (minimum?: string): ReplyArgs => ({
  status: 423,
  headers:
    minimum === undefined ? [] : [{ name: "min-expires", value: minimum }],
});
const ok = (headers: ReplyArgs["headers"] = []): ReplyArgs => ({
  status: 200,
  headers,
});

/** A registrar that answers the REGISTERs with `replies`, one by one. */
async function registration({
  replies,
  expires = 300,
}: {
  replies: ReplyArgs[];
  expires?: number;
}) {
  const trunk = await startFakeTrunk({
    onRequest: ({ index, reply }) => reply(replies[index] ?? replies.at(-1)!),
  });
  trunks.push(trunk);
  const endpoint = await SipEndpoint.create({
    transport: "udp",
    address: "127.0.0.1",
    family: 4,
    port: trunk.sipPort,
    advertisedAddress: "127.0.0.1",
    t1Ms: 40,
    t2Ms: 160,
  });
  endpoints.push(endpoint);
  return {
    trunk,
    registration: new SipRegistration({
      endpoint,
      domain: "example.test",
      user: "alice",
      credentials: { username: "alice", password: "pw" },
      requestedExpiresSeconds: expires,
    }),
  };
}

const sent = (requests: SipRequest[]) =>
  requests.map((request) => ({
    expires: getHeader({ message: request, name: "expires" }),
    signedIn:
      getHeader({ message: request, name: "authorization" }) !== undefined,
  }));

describe("REGISTER: 423 Interval Too Brief", () => {
  it("repeats with Min-Expires when the 423 comes before the challenge", async () => {
    const { trunk, registration: subject } = await registration({
      replies: [tooBrief("600"), challenge, ok()],
    });
    expect(await subject.register()).toMatchObject({
      ok: true,
      expiresSeconds: 600,
    });
    expect(sent(trunk.requests)).toEqual([
      { expires: "300", signedIn: false },
      { expires: "600", signedIn: false },
      { expires: "600", signedIn: true },
    ]);
  });

  it("repeats with Min-Expires when the 423 comes after the challenge, even above one hour", async () => {
    const { trunk, registration: subject } = await registration({
      replies: [challenge, tooBrief("7200"), ok()],
    });
    expect(await subject.register()).toMatchObject({
      ok: true,
      expiresSeconds: 7200,
    });
    expect(sent(trunk.requests)).toEqual([
      { expires: "300", signedIn: false },
      { expires: "300", signedIn: true },
      { expires: "7200", signedIn: true },
    ]);
  });

  it("does not take a challenge after the retry for a wrong password", async () => {
    const { registration: subject } = await registration({
      replies: [challenge, tooBrief("600"), challenge, ok()],
    });
    expect(await subject.register()).toMatchObject({ ok: true });
  });

  it("asks for the longer lifetime right away the next time", async () => {
    const { trunk, registration: subject } = await registration({
      replies: [tooBrief("600"), ok()],
    });
    await subject.register();
    await subject.register();
    expect(sent(trunk.requests).map((r) => r.expires)).toEqual([
      "300",
      "600",
      "600",
    ]);
  });

  it.each([undefined, "soon", "100", "90000"])(
    "names the setting when Min-Expires is %p",
    async (minimum) => {
      const { trunk, registration: subject } = await registration({
        replies: [tooBrief(minimum)],
      });
      const result = await subject.register();
      expect(result.ok).toBe(false);
      expect(result.detail).toContain('"Renew sign-in every"');
      expect(trunk.requests).toHaveLength(1);
    },
  );

  it("gives up after one retry", async () => {
    const { trunk, registration: subject } = await registration({
      replies: [tooBrief("600"), tooBrief("1200")],
    });
    expect((await subject.register()).ok).toBe(false);
    expect(trunk.requests).toHaveLength(2);
  });
});

describe("REGISTER: granted lifetime and refresh", () => {
  it.each<{ headers: ReplyArgs["headers"]; granted: number }>([
    {
      headers: [
        { name: "contact", value: "<sip:alice@127.0.0.1>;expires=120" },
        { name: "expires", value: "200" },
      ],
      granted: 120,
    },
    { headers: [{ name: "expires", value: "200" }], granted: 200 },
    { headers: [], granted: 300 },
  ])("takes $granted seconds", async ({ headers, granted }) => {
    const { registration: subject } = await registration({
      replies: [ok(headers)],
    });
    expect((await subject.register()).expiresSeconds).toBe(granted);
  });

  it("signs in again after 80 % of it, not too often and at most after a day", () => {
    expect(refreshDelayMs({ seconds: 600 })).toBe(480_000);
    expect(refreshDelayMs({ seconds: 1 })).toBe(10_000);
    expect(refreshDelayMs({ seconds: 4_294_967_295 })).toBe(86_400_000);
  });
});

describe("REGISTER: sign-in failures", () => {
  it.each<{ replies: ReplyArgs[]; text: string }>([
    { replies: [challenge], text: "rejected the sign-in (401 Unauthorized)" },
    {
      replies: [challenge, { status: 403 }],
      text: "rejected the sign-in (403 Forbidden). Check the username and password.",
    },
    {
      replies: [{ status: 404 }],
      text: "does not know this account (404 Not Found)",
    },
    { replies: [{ status: 500 }], text: "refused the sign-in (500" },
  ])("says $text", async ({ replies, text }) => {
    const { registration: subject } = await registration({ replies });
    const result = await subject.register();
    expect(result.ok).toBe(false);
    expect(result.detail).toContain(text);
  });
});
