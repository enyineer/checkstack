import { afterEach, describe, expect, it } from "bun:test";
import type { CallEvent, PlaceCallRequest } from "@checkstack/voice-common";
import { compileCallFlow as compileFlow } from "@checkstack/voice-backend-api";
import { createTwilioVoiceProvider } from "./provider";
import { createTwilioRestClient } from "./rest";
import { createMemoryCallStore } from "./test-support/memory-store";
import { TEST_CONFIG } from "./test-support/twilio-client";
import { startTwilioStub } from "./test-support/twilio-stub";

import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();
const compileCallFlow = (
  args: Omit<Parameters<typeof compileFlow>[0], "nodes">,
) => compileFlow({ ...args, nodes });

const stubs: Array<{ stop: () => void }> = [];
afterEach(() => {
  for (const stub of stubs.splice(0)) stub.stop();
});

const hangupFlow = await compileCallFlow({
  flow: {
    id: "f",
    graph: {
      entryNodeId: "h",
      edges: [],
      nodes: [{ id: "h", type: "voice.hangup" }],
    },
  },
  locale: "en",
  variables: {},
});

function request(callId = "c1"): PlaceCallRequest {
  return {
    callId,
    to: "+4915112345678",
    locale: "en",
    flow: hangupFlow,
    variables: {},
  };
}

function setup(options: Parameters<typeof startTwilioStub>[0] = {}) {
  const stub = startTwilioStub(options);
  stubs.push(stub);
  const store = createMemoryCallStore();
  const provider = createTwilioVoiceProvider({
    store,
    rest: createTwilioRestClient({ apiBase: stub.url }),
    now: () => new Date("2026-01-01T00:00:00Z"),
    reconcileDelayMs: 0,
  });
  const events: CallEvent[] = [];
  const place = (config: unknown = TEST_CONFIG, req = request()) =>
    provider.placeCall({
      config,
      request: req,
      onEvent: async (event) => {
        events.push(event);
      },
      // The voice platform's other call tools are not used by Twilio.
    } as Parameters<typeof provider.placeCall>[0]);
  return { stub, store, provider, events, place };
}

describe("Twilio provider placeCall", () => {
  it("creates the call with webhook and status callback URLs and the account credentials", async () => {
    const { stub, place, store, events } = setup();
    await place();
    expect(events).toEqual([]);
    const [created] = stub.requests;
    expect(created?.method).toBe("POST");
    expect(created?.path).toBe(
      `/2010-04-01/Accounts/${TEST_CONFIG.accountSid}/Calls.json`,
    );
    expect(created?.authorization).toBe(
      `Basic ${Buffer.from(`${TEST_CONFIG.accountSid}:${TEST_CONFIG.authToken}`).toString("base64")}`,
    );
    expect(Object.fromEntries(created!.form)).toMatchObject({
      To: "+4915112345678",
      From: "+14155550100",
      Url: "https://cs.example/api/voice-twilio/hooks/twiml?callId=c1&turn=0",
      Method: "POST",
      StatusCallback:
        "https://cs.example/api/voice-twilio/hooks/status?callId=c1",
      StatusCallbackMethod: "POST",
      Timeout: "30",
    });
    expect(created?.form.getAll("StatusCallbackEvent")).toEqual([
      "initiated",
      "ringing",
      "answered",
      "completed",
    ]);
    expect(store.rows.get("c1")?.callSid).toMatch(/^CA/);
  });

  it("uses the API key when one is configured", async () => {
    const { stub, place } = setup();
    await place({
      ...TEST_CONFIG,
      apiKeySid: `SK${"b".repeat(32)}`,
      apiKeySecret: "key-secret-value",
    });
    expect(stub.requests[0]?.authorization).toBe(
      `Basic ${Buffer.from(`SK${"b".repeat(32)}:key-secret-value`).toString("base64")}`,
    );
  });

  it("is idempotent: the same call id never dials twice", async () => {
    const { stub, place, events } = setup();
    await place();
    await place();
    expect(stub.requests).toHaveLength(1);
    expect(events).toEqual([]);
  });

  const creates = (stub: ReturnType<typeof startTwilioStub>) =>
    stub.requests.filter((request) => request.method === "POST");

  it("fails an interrupted creation Twilio never received, without dialing again", async () => {
    const { stub, place, store, events } = setup();
    await store.begin({ callId: "c1" });
    await place();
    expect(creates(stub)).toHaveLength(0);
    expect(events[0]).toMatchObject({ type: "failed", callId: "c1" });
  });

  it("keeps a call Twilio created although its answer was lost", async () => {
    const { stub, place, store, events } = setup({ unconfirmed: "created" });
    await place();
    await place();
    expect(events).toEqual([]);
    expect(creates(stub)).toHaveLength(1);
    expect(store.rows.get("c1")?.callSid).toMatch(/^CA/);
  });

  it("fails a call after an unclear answer only when Twilio does not have it", async () => {
    const { stub, place, events } = setup({ unconfirmed: "not-created" });
    await place();
    expect(creates(stub)).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "failed", callId: "c1" });
  });

  it("leaves the call open when Twilio cannot be asked", async () => {
    const { place, store, events } = setup({
      failWith: { status: 503, code: 20_500, message: "unavailable" },
    });
    await place();
    expect(events).toEqual([]);
    expect(store.rows.get("c1")?.callSid).toBeNull();
  });

  it("reports a Twilio refusal as failed, with Twilio's message and no credentials", async () => {
    const { place, events } = setup({
      failWith: {
        status: 400,
        code: 21211,
        message: "The 'To' number is not a valid phone number.",
      },
    });
    await place();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "failed", callId: "c1" });
    const detail =
      (events[0] as { failure: { message: string } }).failure.message;
    expect(detail).toContain("21211");
    expect(detail).toContain("not a valid phone number");
    expect(detail).not.toContain(TEST_CONFIG.authToken);
    // One invalid number says nothing about Twilio.
    expect(events[0]).toMatchObject({ failure: { cause: "callee" } });
  });

  it("reports an invalid config as failed without echoing values", async () => {
    const { stub, place, events } = setup();
    await place({
      ...TEST_CONFIG,
      publicBaseUrl: "http://insecure.example",
      authToken: "secret-token-secret-token",
    });
    expect(stub.requests).toHaveLength(0);
    const detail =
      (events[0] as { failure: { message: string } }).failure.message;
    expect(detail).toContain("https");
    expect(detail).not.toContain("secret-token");
    expect(events[0]).toMatchObject({
      failure: { cause: "provider", stage: "setup" },
    });
  });
});

describe("Twilio provider test()", () => {
  it("checks the credentials when no number is given", async () => {
    const { stub, provider } = setup();
    const result = await provider.testConnection!({ config: TEST_CONFIG, to: "" });
    expect(result).toMatchObject({ ok: true });
    expect(result.message).toContain("No call was placed");
    expect(stub.requests[0]?.method).toBe("GET");
  });

  it("places a short call that says one sentence, with inline TwiML and no webhooks", async () => {
    const { stub, provider } = setup();
    const result = await provider.testConnection!({
      config: TEST_CONFIG,
      to: "+4915112345678",
    });
    expect(result.ok).toBe(true);
    const form = stub.requests[0]!.form;
    expect(form.get("Twiml")).toContain("This is a test call from Checkstack");
    expect(form.get("Twiml")).toContain("<Hangup/>");
    expect(form.get("Url")).toBeNull();
    expect(form.get("StatusCallback")).toBeNull();
  });

  it("explains a rejected credential and a bad config", async () => {
    const { provider } = setup({
      failWith: { status: 401, code: 20003, message: "Authenticate" },
    });
    const refused = await provider.testConnection!({ config: TEST_CONFIG, to: "" });
    expect(refused.ok).toBe(false);
    expect(refused.message).toContain("20003");
    expect(refused.message).not.toContain(TEST_CONFIG.authToken);
    expect(
      (await provider.testConnection!({ config: { accountSid: "nope" }, to: "" })).ok,
    ).toBe(false);
  });
});
