import type { SpeechReply } from "@checkstack/voice-common";
import { describe, expect, it } from "bun:test";
import { compileCallFlow as compileFlow } from "@checkstack/voice-backend-api";
import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";
import { fillerPhrases, type FlowGraph } from "@checkstack/voice-common";
import { escapeXml } from "./twiml";
import { createFakeHost } from "./test-support/fake-host";
import { createMemoryCallStore } from "./test-support/memory-store";
import {
  nextActionOf,
  TEST_CONFIG,
  twilioRequest,
} from "./test-support/twilio-client";
import {
  createWebhookHandler,
  eventTypeOfStatus,
  MAX_WEBHOOK_BODY_BYTES,
} from "./webhook";

const nodes = createBuiltInFlowNodeTypeRegistry();
const compileCallFlow = (
  args: Omit<Parameters<typeof compileFlow>[0], "nodes">,
) => compileFlow({ ...args, nodes });

const HOOKS = "/api/voice-twilio/hooks";

const GRAPH: FlowGraph = {
  entryNodeId: "ask",
  nodes: [
    {
      id: "ask",
      type: "voice.keypress",
      prompt: {
        en: "Alert on {{system.name}}. Press 1 to acknowledge, 2 to decline.",
      },
      keys: ["1", "2"],
      timeoutSeconds: 8,
      maxRetries: 1,
    },
    {
      id: "ack",
      type: "voice.action",
      action: "acknowledge",
      confirm: { en: "Acknowledged." },
    },
    {
      id: "decline",
      type: "voice.action",
      action: "decline",
    },
  ],
  edges: [
    { from: { nodeId: "ask", port: "1" }, to: "ack" },
    { from: { nodeId: "ask", port: "2" }, to: "decline" },
    { from: { nodeId: "ask", port: "no-answer" }, to: "ask" },
    { from: { nodeId: "ask", port: "invalid" }, to: "ask" },
  ],
};

/** One listen node ("say-it") whose intent "acknowledge" acknowledges; nothing else is connected. */
function listenGraph({
  prompt,
  mode,
  phrases,
  keys = [],
  maxRetries = 0,
}: {
  prompt: string;
  mode: "keywords" | "assistant";
  phrases: string[];
  keys?: string[];
  maxRetries?: number;
}): FlowGraph {
  return {
    entryNodeId: "say-it",
    nodes: [
      {
        id: "say-it",
        type: "voice.listen",
        prompt: { en: prompt },
        timeoutSeconds: 5,
        maxSeconds: 5,
        mode,
        keys,
        intents: [
          { id: "acknowledge", label: "Acknowledge", phrases: { en: phrases } },
        ],
        maxRetries,
      },
      {
        id: "ack",
        type: "voice.action",
        action: "acknowledge",
      },
    ],
    edges: [
      { from: { nodeId: "say-it", port: "intent:acknowledge" }, to: "ack" },
      ...keys.map((key) => ({
        from: { nodeId: "say-it", port: key },
        to: "ack",
      })),
    ],
  };
}

async function setup({
  config = TEST_CONFIG as unknown,
  graph = GRAPH,
  respond,
  assistantLimitMs,
}: {
  assistantLimitMs?: number;
  config?: unknown;
  graph?: FlowGraph;
  respond?: Parameters<typeof createFakeHost>[0]["respond"];
} = {}) {
  const store = createMemoryCallStore();
  const fake = createFakeHost({ config, respond, nodes });
  const warnings: string[] = [];
  const handle = createWebhookHandler({
    store,
    host: fake.host,
    logger: { warn: (message) => warnings.push(message), debug: () => {} },
    now: () => new Date("2026-01-01T00:00:00Z"),
    assistantLimitMs,
  });
  await store.begin({ callId: "c1" });
  fake.add({
    callId: "c1",
    flow: await compileCallFlow({
      flow: { id: "f", graph },
      locale: "en",
      variables: { "system.name": "Checkout" },
    }),
  });
  return { store, fake, handle, warnings };
}

const answer = () =>
  twilioRequest({
    path: `${HOOKS}/twiml`,
    query: { callId: "c1", turn: "0" },
    params: { CallSid: "CA1" },
  });

describe("Twilio webhooks", () => {
  it("answers with the first prompt, then acknowledges on key 1 (full call)", async () => {
    const { handle, fake } = await setup();
    const first = await handle(answer());
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toContain("text/xml");
    const prompt = await first.text();
    expect(prompt).toContain(
      "Alert on Checkout. Press 1 to acknowledge, 2 to decline.",
    );
    // Only the answered call starts with the pause for the phone's audio path.
    expect(prompt).toContain('<Response><Pause length="1"/>');
    const next = nextActionOf({ twiml: prompt });
    expect(next?.query).toEqual({ callId: "c1", turn: "1", step: "ask" });

    const second = await handle(
      twilioRequest({
        path: next!.path,
        query: next!.query,
        params: { CallSid: "CA1", Digits: "1" },
      }),
    );
    const after = await second.text();
    expect(after).toContain("<Say");
    expect(after).not.toContain('<Pause length="1"/>');
    expect(fake.events.map((e) => e.type)).toEqual(["answered", "digits"]);
    expect(fake.state({ callId: "c1" })).toMatchObject({
      status: "done",
      outcome: "acknowledge",
    });
  });

  it("reports speech with Twilio's text and confidence (no second transcription)", async () => {
    const graph = listenGraph({
      prompt: "Say it.",
      mode: "keywords",
      phrases: ["acknowledge"],
      keys: [],
      maxRetries: 0,
    });
    const { handle, fake } = await setup({ graph });
    const first = nextActionOf({
      twiml: await (await handle(answer())).text(),
    })!;
    await handle(
      twilioRequest({
        path: first.path,
        query: first.query,
        params: { SpeechResult: "yes I acknowledge", Confidence: "0.91" },
      }),
    );
    expect(fake.events[1]).toMatchObject({
      type: "speech",
      stepId: "say-it",
      text: "yes I acknowledge",
      confidence: 0.91,
    });
    expect(fake.state({ callId: "c1" })?.outcome).toBe("acknowledge");
  });

  it("lets the assistant decide an assistant-mode spoken answer and reports its reply", async () => {
    const graph = listenGraph({
      prompt: "Tell me.",
      mode: "assistant",
      phrases: [],
      keys: ["1"],
      maxRetries: 1,
    });
    const asked: string[] = [];
    const {
      store,
      handle: _unused,
      fake,
    } = await setup({
      graph,
      respond: async ({ transcript }) => {
        asked.push(transcript);
        return { kind: "intent", intent: "acknowledge" };
      },
    });
    const handle = createWebhookHandler({
      store,
      host: fake.host,
      logger: { warn() {}, debug() {} },
    });
    const first = nextActionOf({
      twiml: await (await handle(answer())).text(),
    })!;
    await handle(
      twilioRequest({
        path: first.path,
        query: first.query,
        params: { SpeechResult: "I'll take care of it", Confidence: "0.8" },
      }),
    );
    expect(asked).toEqual(["I'll take care of it"]);
    expect(fake.events[1]).toMatchObject({
      type: "speech",
      reply: { kind: "intent", intent: "acknowledge" },
    });
    expect(fake.state({ callId: "c1" })?.outcome).toBe("acknowledge");
  });

  it("an assistant that throws leaves the step to its phrase rules and keys", async () => {
    const graph = listenGraph({
      prompt: "Tell me.",
      mode: "assistant",
      phrases: ["yes"],
      keys: [],
      maxRetries: 0,
    });
    const { store, fake, warnings } = await setup({
      graph,
      respond: async () => {
        throw new Error("model down");
      },
    });
    const handle = createWebhookHandler({
      store,
      host: fake.host,
      logger: { warn: (m) => warnings.push(m), debug() {} },
    });
    const first = nextActionOf({
      twiml: await (await handle(answer())).text(),
    })!;
    // No phrase matches "I could look at it", so the assistant is asked, and fails.
    await handle(
      twilioRequest({
        path: first.path,
        query: first.query,
        params: { SpeechResult: "I could look at it", Confidence: "0.9" },
      }),
    );
    expect(fake.events[1]).toMatchObject({
      reply: { kind: "unanswered", reason: "connection" },
    });
    expect(fake.state({ callId: "c1" })?.outcome).not.toBe("acknowledge");
    expect(warnings.join(" ")).toContain("model down");
  });

  it("never asks the assistant about an answer the step's own phrases match (no AI cost for a plain yes)", async () => {
    const graph = listenGraph({
      prompt: "Tell me.",
      mode: "assistant",
      phrases: ["yes"],
      keys: [],
      maxRetries: 0,
    });
    const asked: string[] = [];
    const { store, fake } = await setup({
      graph,
      respond: async ({ transcript }) => {
        asked.push(transcript);
        return undefined;
      },
    });
    const handle = createWebhookHandler({
      store,
      host: fake.host,
      logger: { warn() {}, debug() {} },
    });
    const first = nextActionOf({
      twiml: await (await handle(answer())).text(),
    })!;
    await handle(
      twilioRequest({
        path: first.path,
        query: first.query,
        params: { SpeechResult: "Yes", Confidence: "0.9" },
      }),
    );
    expect(asked).toEqual([]);
    expect(fake.state({ callId: "c1" })?.outcome).toBe("acknowledge");
  });

  it("reports silence as a timeout and repeats the prompt (maxRepeats 1), then ends as a timeout", async () => {
    const { handle, fake } = await setup();
    const first = nextActionOf({
      twiml: await (await handle(answer())).text(),
    })!;
    const repeated = await (
      await handle(
        twilioRequest({
          path: first.path,
          query: { ...first.query, timeout: "1" },
        }),
      )
    ).text();
    expect(repeated).toContain("<Gather");
    const second = nextActionOf({ twiml: repeated })!;
    expect(second.query.turn).toBe("2");
    const ended = await (
      await handle(
        twilioRequest({
          path: second.path,
          query: { ...second.query, timeout: "1" },
        }),
      )
    ).text();
    expect(ended).toContain("<Hangup/>");
    expect(fake.events.map((e) => e.type)).toEqual([
      "answered",
      "timeout",
      "timeout",
    ]);
    expect(fake.state({ callId: "c1" })?.outcome).toBe("timeout");
  });

  it("refuses an unsigned, tampered or wrong-URL request and reveals nothing about the call", async () => {
    const { handle, fake } = await setup();
    const tampered = twilioRequest({
      path: `${HOOKS}/twiml`,
      query: { callId: "c1", turn: "0" },
      signature: "bm9wZQ==",
    });
    expect((await handle(tampered)).status).toBe(403);

    const wrongToken = twilioRequest({
      path: `${HOOKS}/twiml`,
      query: { callId: "c1", turn: "0" },
      authToken: "x".repeat(32),
    });
    expect((await handle(wrongToken)).status).toBe(403);

    // Signed for another host: the public address is what counts, not the host the pod saw.
    const wrongUrl = twilioRequest({
      path: `${HOOKS}/twiml`,
      query: { callId: "c1", turn: "0" },
      publicBaseUrl: "https://evil.example",
    });
    expect((await handle(wrongUrl)).status).toBe(403);

    // Query changed after signing.
    const good = twilioRequest({
      path: `${HOOKS}/twiml`,
      query: { callId: "c1", turn: "0" },
    });
    const moved = new Request(good.url.replace("callId=c1", "callId=c2"), {
      method: "POST",
      headers: good.headers,
      body: "AccountSid=" + TEST_CONFIG.accountSid,
    });
    expect((await handle(moved)).status).toBe(403);

    const unsigned = new Request(
      `http://pod:3000${HOOKS}/twiml?callId=c1&turn=0`,
      { method: "POST", body: "" },
    );
    expect((await handle(unsigned)).status).toBe(403);
    expect(fake.events).toEqual([]);
  });

  it("refuses a signed request for another account", async () => {
    const { handle } = await setup();
    const request = twilioRequest({
      path: `${HOOKS}/twiml`,
      query: { callId: "c1", turn: "0" },
      params: { AccountSid: `AC${"b".repeat(32)}` },
    });
    expect((await handle(request)).status).toBe(403);
  });

  it("answers a duplicate of the last turn with the same TwiML and applies it once", async () => {
    const { handle, fake } = await setup();
    const a = await (await handle(answer())).text();
    const b = await (await handle(answer())).text();
    expect(b).toBe(a);
    expect(fake.events.map((e) => e.type)).toEqual(["answered"]);
  });

  it("refuses an older turn (replay) and a turn from the future", async () => {
    const { handle, fake } = await setup();
    const first = nextActionOf({
      twiml: await (await handle(answer())).text(),
    })!;
    await handle(
      twilioRequest({
        path: first.path,
        query: first.query,
        params: { Digits: "7" },
      }),
    );
    // Turn 1 was handled: turn 0 is now a replay and turn 5 does not exist yet.
    expect((await handle(answer())).status).toBe(410);
    expect(
      (
        await handle(
          twilioRequest({
            path: first.path,
            query: { ...first.query, turn: "5" },
          }),
        )
      ).status,
    ).toBe(400);
    expect(fake.events.map((e) => e.type)).toEqual(["answered", "digits"]);
  });

  it("two concurrent copies of one turn apply it exactly once", async () => {
    const { handle, fake } = await setup();
    const [a, b] = await Promise.all([handle(answer()), handle(answer())]);
    expect(await a.text()).toBe(await b.text());
    expect(fake.events.filter((e) => e.type === "answered")).toHaveLength(1);
  });

  it("rejects an unknown call id and a call that belongs to another provider", async () => {
    const { handle, fake } = await setup();
    const unknown = twilioRequest({
      path: `${HOOKS}/twiml`,
      query: { callId: "nope", turn: "0" },
    });
    expect((await handle(unknown)).status).toBe(404);
    fake.add({
      callId: "c2",
      providerId: "sip",
      flow: await compileCallFlow({
        flow: { id: "f", graph: GRAPH },
        locale: "en",
        variables: {},
      }),
    });
    const store = createMemoryCallStore();
    await store.begin({ callId: "c2" });
    const other = createWebhookHandler({
      store,
      host: fake.host,
      logger: { warn() {}, debug() {} },
    });
    expect(
      (
        await other(
          twilioRequest({
            path: `${HOOKS}/twiml`,
            query: { callId: "c2", turn: "0" },
          }),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await handle(
          twilioRequest({ path: `${HOOKS}/twiml`, query: { turn: "0" } }),
        )
      ).status,
    ).toBe(400);
  });

  it("maps status callbacks onto events once each and ignores in-progress", async () => {
    const { handle, fake } = await setup();
    const status = ({ value, sequence }: { value: string; sequence: string }) =>
      handle(
        twilioRequest({
          path: `${HOOKS}/status`,
          query: { callId: "c1" },
          params: { CallStatus: value, SequenceNumber: sequence },
        }),
      );
    expect((await status({ value: "initiated", sequence: "0" })).status).toBe(
      204,
    );
    await status({ value: "ringing", sequence: "1" });
    await status({ value: "ringing", sequence: "1" });
    await status({ value: "in-progress", sequence: "2" });
    await status({ value: "completed", sequence: "3" });
    expect(fake.events.map((e) => e.type)).toEqual(["ringing", "completed"]);
    const unknown = await handle(
      twilioRequest({
        path: `${HOOKS}/status`,
        query: { callId: "zzz" },
        params: { CallStatus: "ringing" },
      }),
    );
    expect(unknown.status).toBe(404);
  });

  it("maps every terminal Twilio status", () => {
    expect(eventTypeOfStatus({ status: "busy" })).toBe("busy");
    expect(eventTypeOfStatus({ status: "no-answer" })).toBe("no_answer");
    expect(eventTypeOfStatus({ status: "failed" })).toBe("failed");
    expect(eventTypeOfStatus({ status: "canceled" })).toBe("failed");
    expect(eventTypeOfStatus({ status: "queued" })).toBeUndefined();
    expect(eventTypeOfStatus({ status: "in-progress" })).toBeUndefined();
  });

  it("answers 503 when Twilio is not configured, 405 for a GET, 404 for an unknown route, 413 for a huge body", async () => {
    const { handle } = await setup({ config: {} });
    expect((await handle(answer())).status).toBe(503);
    const ok = await setup();
    expect(
      (await ok.handle(new Request(`http://pod${HOOKS}/twiml`))).status,
    ).toBe(405);
    expect(
      (await ok.handle(twilioRequest({ path: `${HOOKS}/other` }))).status,
    ).toBe(404);
    const huge = new Request(`http://pod${HOOKS}/twiml?callId=c1&turn=0`, {
      method: "POST",
      body: "x".repeat(MAX_WEBHOOK_BODY_BYTES + 1),
    });
    expect((await ok.handle(huge)).status).toBe(413);
  });

  it("a failing report leaves the turn open so Twilio's retry works", async () => {
    const { store, fake, handle } = await setup();
    const failing = createWebhookHandler({
      store,
      host: {
        ...fake.host,
        reportEvent: async () => {
          throw new Error("db down");
        },
      },
      logger: { warn() {}, debug() {} },
    });
    expect((await failing(answer())).status).toBe(500);
    expect(store.rows.get("c1")?.turn).toBe(0);
    expect((await handle(answer())).status).toBe(200);
  });

  it("never confirms an answer that could not be stored, and tries again first", async () => {
    const { store, fake, handle } = await setup();
    const next = nextActionOf({ twiml: await (await handle(answer())).text() });
    let attempts = 0;
    const failing = createWebhookHandler({
      store,
      host: {
        ...fake.host,
        reportEvent: async () => {
          attempts++;
          throw new Error("db down");
        },
      },
      logger: { warn() {}, debug() {} },
    });
    const response = await failing(
      twilioRequest({
        path: next!.path,
        query: next!.query,
        params: { CallSid: "CA1", Digits: "1" },
      }),
    );
    const body = await response.text();
    expect(body).toContain("could not be recorded");
    expect(body).toContain("<Hangup");
    expect(attempts).toBe(3);
    expect(store.rows.get("c1")?.turn).toBe(1);
  });

  it("answers before Twilio gives up when the assistant takes too long", async () => {
    const graph = listenGraph({
      prompt: "Tell me.",
      mode: "assistant",
      phrases: [],
      keys: ["1"],
    });
    const context = await setup({
      graph,
      assistantLimitMs: 20,
      respond: () => new Promise(() => {}),
    });
    const next = nextActionOf({
      twiml: await (await context.handle(answer())).text(),
    });
    const response = await context.handle(
      twilioRequest({
        path: next!.path,
        query: next!.query,
        params: { CallSid: "CA1", SpeechResult: "maybe", Confidence: "0.9" },
      }),
    );
    expect(response.status).toBe(200);
    expect(context.fake.events.at(-1)).toMatchObject({ type: "speech" });
    expect(context.fake.events.at(-1)).toMatchObject({
      reply: { kind: "unanswered", reason: "budget" },
    });
  });

  it("asks the assistant without holding the call's lock", async () => {
    const graph = listenGraph({
      prompt: "Tell me.",
      mode: "assistant",
      phrases: [],
      keys: ["1"],
    });
    let unlockedDuringRequest = false;
    const context = await setup({
      graph,
      respond: async () => {
        // Only possible while nobody holds the lock of this call.
        await context.store.locked({
          callId: "c1",
          run: async () => {
            unlockedDuringRequest = true;
            return { result: true };
          },
        });
        return { kind: "intent", intent: "acknowledge" };
      },
    });
    const { handle, fake } = context;
    const next = nextActionOf({
      twiml: await (await handle(answer())).text(),
    })!;
    const spoken = () =>
      handle(
        twilioRequest({
          path: next.path,
          query: next.query,
          params: { SpeechResult: "sure thing", Confidence: "0.8" },
        }),
      );
    // Two copies of the request: applied once, answered alike.
    const [a, b] = await Promise.all([spoken(), spoken()]);
    expect(await a.text()).toBe(await b.text());
    expect(unlockedDuringRequest).toBe(true);
    expect(fake.events.map((event) => event.type)).toEqual([
      "answered",
      "speech",
    ]);
  }, 5000);
});

describe("Twilio webhooks with the thinking sound", () => {
  const graph = listenGraph({
    prompt: "Tell me.",
    mode: "assistant",
    phrases: ["yes"],
    keys: ["1"],
    maxRetries: 2,
  });
  const spoken: SpeechReply = { kind: "speak", text: "It returns status 503." };

  /** A call that asked a question; `release` lets the assistant answer. */
  async function asking({
    quickAnswerMs = 20,
    sound = true,
    fillers = false,
  } = {}) {
    let release!: (reply: SpeechReply) => void;
    const answered = new Promise<SpeechReply>((resolve) => {
      release = resolve;
    });
    let asked = 0;
    const store = createMemoryCallStore();
    const fake = createFakeHost({
      config: TEST_CONFIG,
      nodes,
      thinkingSound: sound,
      fillers,
      respond: async () => {
        asked += 1;
        return answered;
      },
    });
    let clock = Date.parse("2026-01-01T00:00:00Z");
    const pod = () =>
      createWebhookHandler({
        store,
        host: fake.host,
        logger: { warn() {}, debug() {} },
        now: () => new Date(clock),
        quickAnswerMs,
      });
    const handle = pod();
    await store.begin({ callId: "c1" });
    fake.add({
      callId: "c1",
      flow: await compileCallFlow({
        flow: { id: "f", graph },
        locale: "en",
        variables: {},
      }),
    });
    const first = nextActionOf({
      twiml: await (await handle(answer())).text(),
    })!;
    const question = () =>
      twilioRequest({
        path: first.path,
        query: first.query,
        params: { SpeechResult: "what is wrong", Confidence: "0.8" },
      });
    const wait = (handler = handle) =>
      handler(
        twilioRequest({
          path: `${HOOKS}/wait`,
          query: first.query,
          params: { CallSid: "CA1" },
        }),
      );
    return {
      store,
      fake,
      handle,
      pod,
      first,
      question,
      wait,
      release,
      asked: () => asked,
      pass: (ms: number) => {
        clock += ms;
      },
    };
  }

  it("answers the webhook at once with the sound, then speaks the answer from any pod", async () => {
    const call = await asking();
    const waiting = await (await call.handle(call.question())).text();
    expect(waiting).toContain("<Play>");
    expect(waiting).toContain("/thinking.wav</Play>");
    expect(waiting).toContain("/wait?");
    expect(call.fake.events.map((event) => event.type)).toEqual(["answered"]);
    // A repeated request asks no second time.
    await call.handle(call.question());
    expect(await (await call.wait()).text()).toContain("<Play>");

    call.release(spoken);
    await Bun.sleep(10);
    const answeredTwiml = await (await call.wait(call.pod())).text();
    expect(answeredTwiml).toContain("It returns status 503.");
    expect(answeredTwiml).toContain("Anything else?");
    expect(call.asked()).toBe(1);
    expect(call.fake.events[1]).toMatchObject({
      type: "speech",
      text: "what is wrong",
      reply: spoken,
    });
    expect(call.store.rows.get("c1")?.pending).toBeNull();
    // A retry of the wait request gets the same document.
    expect(await (await call.wait()).text()).toBe(answeredTwiml);
  });

  it("speaks an answer that is ready at once without any sound", async () => {
    const call = await asking({ quickAnswerMs: 500 });
    call.release(spoken);
    const twiml = await (await call.handle(call.question())).text();
    expect(twiml).not.toContain("<Play>");
    expect(twiml).toContain("It returns status 503.");
  });

  it("lets a key pressed during the sound win over the answer", async () => {
    const call = await asking();
    await call.handle(call.question());
    await call.handle(
      twilioRequest({
        path: call.first.path,
        query: call.first.query,
        params: { CallSid: "CA1", Digits: "1" },
      }),
    );
    expect(call.fake.state({ callId: "c1" })?.outcome).toBe("acknowledge");
    call.release(spoken);
    await Bun.sleep(10);
    expect(call.fake.events.map((event) => event.type)).toEqual([
      "answered",
      "digits",
    ]);
    expect(call.store.rows.get("c1")?.pending).toBeNull();
  });

  it("gives up on an answer that never comes and says so", async () => {
    const call = await asking();
    await call.handle(call.question());
    call.pass(60_000);
    const twiml = await (await call.wait()).text();
    expect(twiml).toContain("Sorry, something went wrong on my side. Please ask me again.");
    expect(call.fake.events[1]).toMatchObject({
      reply: { kind: "unanswered", reason: "budget" },
    });
  });

  const PHRASES = fillerPhrases({ locale: "en" })!;
  const saidIn = (twiml: string, list: readonly string[]) =>
    list.filter((phrase) =>
      twiml.includes(`>${escapeXml({ text: phrase })}</Say>`),
    );

  it("says a short phrase only once the answer misses the first round, and only once", async () => {
    const call = await asking({ fillers: true });
    // A second of silence: an answer that is there by then needs no phrase.
    const first = await (await call.handle(call.question())).text();
    expect(first).not.toContain("<Say");
    expect(first).not.toContain("<Play>");
    const second = await (await call.wait()).text();
    expect(saidIn(second, PHRASES.first)).toHaveLength(1);
    expect(second.indexOf("<Say")).toBeLessThan(second.indexOf("<Play>"));
    const again = await (await call.wait()).text();
    expect(again).not.toContain("<Say");
    expect(again).toContain("<Play>");
  });

  it("says a phrase with the sound off, and waits in silence after it", async () => {
    const call = await asking({ fillers: true, sound: false });
    const first = await (await call.handle(call.question())).text();
    expect(first).not.toContain("<Say");
    const second = await (await call.wait()).text();
    expect(saidIn(second, PHRASES.first)).toHaveLength(1);
    expect(second).not.toContain("<Play>");
    expect(second).toContain("/wait?");
    const again = await (await call.wait()).text();
    expect(again).not.toContain("<Say");
    expect(again).toContain('timeout="1"');
    call.release(spoken);
    await Bun.sleep(10);
    expect(await (await call.wait()).text()).toContain("It returns status 503.");
  });

  it("says no phrase for an answer that is ready at once", async () => {
    const call = await asking({ fillers: true, quickAnswerMs: 500 });
    call.release(spoken);
    const twiml = await (await call.handle(call.question())).text();
    expect(saidIn(twiml, PHRASES.first)).toEqual([]);
    expect(twiml).toContain("It returns status 503.");
  });

  it("says one longer phrase for a very long wait, and no third", async () => {
    const call = await asking({ fillers: true });
    await call.handle(call.question());
    await call.wait();
    call.pass(7000);
    expect(saidIn(await (await call.wait()).text(), PHRASES.longer)).toEqual([]);
    call.pass(1000);
    const late = await (await call.wait(call.pod())).text();
    expect(saidIn(late, PHRASES.longer)).toHaveLength(1);
    call.pass(3000);
    expect(await (await call.wait()).text()).not.toContain("<Say");
    expect(call.store.rows.get("c1")?.fillers).toEqual({ first: 1, longer: 1 });
  });

  it("takes another phrase for the next answer of the call, on any pod", async () => {
    const said = async (first: number) => {
      const call = await asking({ fillers: true });
      const row = call.store.rows.get("c1")!;
      call.store.rows.set("c1", { ...row, fillers: { first, longer: 0 } });
      await call.handle(call.question());
      const twiml = await (await call.wait()).text();
      return saidIn(twiml, PHRASES.first)[0];
    };
    expect(await said(1)).not.toBe(await said(0));
  });

  it("serves the sound as a WAV file, without a signature", async () => {
    const call = await asking();
    const response = await call.handle(
      new Request(`https://status.example.com${HOOKS}/thinking.wav`),
    );
    expect(response.headers.get("content-type")).toBe("audio/wav");
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("RIFF");
  });
});
