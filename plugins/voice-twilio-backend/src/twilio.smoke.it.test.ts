/**
 * Smoke test against the REAL Twilio API. It places real calls and costs a few
 * cents, so it only runs when you provide an account:
 *
 *   TWILIO_ACCOUNT_SID=AC...        your Account SID
 *   TWILIO_AUTH_TOKEN=...           your auth token
 *   TWILIO_FROM_NUMBER=+1...        a Twilio number of that account (E.164)
 *   TWILIO_TO_NUMBER=+49...         YOUR phone: it is called (a trial account
 *                                   must have verified it)
 *   TWILIO_PUBLIC_BASE_URL=https://abc.ngrok.app   OPTIONAL, enables the
 *                                   interactive test; a public https address
 *                                   that reaches this machine's port
 *                                   TWILIO_SMOKE_PORT (default 8787), for
 *                                   example `ngrok http 8787`
 *
 * Run it from the repo root:
 *
 *   bun test plugins/voice-twilio-backend/src/twilio.smoke.it.test.ts
 *
 * Without the variables every test is skipped. Nothing is written to a
 * database; the interactive test serves the real webhook handler from memory.
 */
import { describe, expect, it } from "bun:test";
import {
  compileCallFlow as compileFlow,
  type CallEvent,
} from "@checkstack/voice-backend-api";
import { defaultCallFlowGraph } from "@checkstack/voice-common";
import { createTwilioVoiceProvider } from "./provider";
import { createFakeHost } from "./test-support/fake-host";
import { createMemoryCallStore } from "./test-support/memory-store";
import { createWebhookHandler } from "./webhook";

import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();
const compileCallFlow = (
  args: Omit<Parameters<typeof compileFlow>[0], "nodes">,
) => compileFlow({ ...args, nodes });

const smokeConfigured = Boolean(
  process.env.TWILIO_ACCOUNT_SID &&
  process.env.TWILIO_AUTH_TOKEN &&
  process.env.TWILIO_FROM_NUMBER &&
  process.env.TWILIO_TO_NUMBER,
);
const interactiveConfigured = Boolean(
  process.env.TWILIO_ACCOUNT_SID &&
  process.env.TWILIO_AUTH_TOKEN &&
  process.env.TWILIO_FROM_NUMBER &&
  process.env.TWILIO_TO_NUMBER &&
  process.env.TWILIO_PUBLIC_BASE_URL,
);

const env = (name: string): string => process.env[name] ?? "";

const config = () => ({
  accountSid: env("TWILIO_ACCOUNT_SID"),
  authToken: env("TWILIO_AUTH_TOKEN"),
  fromNumber: env("TWILIO_FROM_NUMBER"),
  // The credentials check and the test call need no webhook; any https address passes validation.
  publicBaseUrl:
    process.env.TWILIO_PUBLIC_BASE_URL ?? "https://example.invalid",
  ringTimeoutSeconds: 30,
});

describe.skipIf(!smokeConfigured)("Twilio smoke (real account)", () => {
  const provider = createTwilioVoiceProvider({
    store: createMemoryCallStore(),
  });

  it("accepts the credentials without placing a call", async () => {
    const result = await provider.testConnection!({ config: config(), to: "" });
    expect(result).toMatchObject({ ok: true });
  });

  it("places the one-sentence test call to your phone", async () => {
    const result = await provider.testConnection!({
      config: config(),
      to: env("TWILIO_TO_NUMBER"),
    });
    expect(result).toMatchObject({ ok: true });
    console.log(
      `[twilio smoke] ${result.message} Answer it: you should hear one sentence.`,
    );
  }, 30_000);
});

describe.skipIf(!interactiveConfigured)(
  "Twilio smoke, interactive (real account, real webhooks)",
  () => {
    it("calls you, reads the alert and acknowledges when you press 1", async () => {
      const port = Number(process.env.TWILIO_SMOKE_PORT ?? 8787);
      const callId = `smoke-${Date.now()}`;
      const fake = createFakeHost({ config: config(), nodes });
      // The webhook handler and the provider share one call table.
      const store = createMemoryCallStore();
      const handler = createWebhookHandler({
        store,
        host: fake.host,
        logger: { warn: (message) => console.warn(message), debug: () => {} },
      });
      const server = Bun.serve({ port, fetch: (req) => handler(req) });
      try {
        const flow = await compileCallFlow({
          flow: { id: "smoke", graph: defaultCallFlowGraph() },
          locale: "en",
          variables: {
            "problem.title": "Smoke test alert",
            "system.name": "Checkstack",
          },
        });
        fake.add({ callId, flow });
        const events: CallEvent[] = [];
        const provider = createTwilioVoiceProvider({ store });
        console.log(
          `[twilio smoke] Calling ${env("TWILIO_TO_NUMBER")}. Answer and press 1.`,
        );
        await provider.placeCall({
          config: config(),
          request: {
            callId,
            to: env("TWILIO_TO_NUMBER"),
            locale: "en",
            flow,
            variables: {},
          },
          onEvent: async (event) => {
            events.push(event);
          },
        } as Parameters<typeof provider.placeCall>[0]);
        expect(events.filter((event) => event.type === "failed")).toEqual([]);

        const deadline = Date.now() + 120_000;
        while (
          Date.now() < deadline &&
          fake.state({ callId })?.outcome === undefined
        ) {
          await Bun.sleep(500);
        }
        expect(fake.state({ callId })?.outcome).toBe("acknowledge");
      } finally {
        server.stop(true);
      }
    }, 150_000);
  },
);
