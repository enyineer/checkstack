import { extractErrorMessage, Versioned } from "@checkstack/common";
import type { VoiceProvider } from "@checkstack/voice-backend-api";
import type { CallEvent } from "@checkstack/voice-common";
import {
  describeConfig,
  resolveTwilioConfig,
  twilioConfigSchema,
  webhookUrl,
  type TwilioConfig,
} from "./config";
import { TWILIO_LOCAL_PROVIDER_ID, WEBHOOK_PATH } from "./plugin-metadata";
import { createTwilioRestClient, type TwilioRestClient } from "./rest";
import type { TwilioCallStore } from "./store";
import { sayOnceTwiml, twilioLanguage } from "./twiml";

const TEST_SENTENCE =
  "This is a test call from Checkstack. Voice calls are working. Goodbye.";

export interface TwilioProviderDeps {
  store: TwilioCallStore;
  /** Replaceable for tests; defaults to the real Twilio REST API. */
  rest?: TwilioRestClient;
  now?: () => Date;
}

function failed({
  callId,
  at,
  detail,
}: {
  callId: string;
  at: Date;
  detail: string;
}): CallEvent {
  return {
    type: "failed",
    callId,
    at: at.toISOString(),
    detail: detail.slice(0, 500),
  };
}

/**
 * The Twilio phone provider. `placeCall` only hands the call to Twilio: the
 * call then lives in Twilio, which asks the webhooks (see `webhook.ts`) what to
 * say next. The pod that placed the call keeps nothing, so any pod can answer
 * the next webhook.
 */
export function createTwilioVoiceProvider({
  store,
  rest = createTwilioRestClient(),
  now = () => new Date(),
}: TwilioProviderDeps): VoiceProvider {
  return {
    id: TWILIO_LOCAL_PROVIDER_ID,
    label: "Twilio",
    capabilities: { dtmf: true, speechInput: true },
    config: new Versioned({ version: 1, schema: twilioConfigSchema }),

    async placeCall({ config: rawConfig, request, onEvent }) {
      const resolved = resolveTwilioConfig({ input: rawConfig });
      if (!resolved.ok) {
        await onEvent(
          failed({
            callId: request.callId,
            at: now(),
            detail: resolved.message,
          }),
        );
        return;
      }
      const config = resolved.config;

      // `placeCall` is idempotent on the call id: a call Twilio already has is
      // never created again, and one whose creation was interrupted is not
      // guessed at (it might be ringing a phone) but failed.
      const { created, row } = await store.begin({ callId: request.callId });
      if (!created) {
        if (row.callSid === null) {
          await onEvent(
            failed({
              callId: request.callId,
              at: now(),
              detail:
                "Placing the call was interrupted before Twilio confirmed it",
            }),
          );
        }
        return;
      }

      try {
        const query = { callId: request.callId };
        const { sid } = await rest.createCall({
          config,
          args: {
            to: request.to,
            from: config.fromNumber,
            url: webhookUrl({
              config,
              hooksPath: WEBHOOK_PATH,
              path: "twiml",
              query: { ...query, turn: "0" },
            }),
            statusCallback: webhookUrl({
              config,
              hooksPath: WEBHOOK_PATH,
              path: "status",
              query,
            }),
            timeoutSeconds: config.ringTimeoutSeconds,
          },
        });
        await store.setSid({ callId: request.callId, callSid: sid });
      } catch (error) {
        await onEvent(
          failed({
            callId: request.callId,
            at: now(),
            detail: extractErrorMessage(error),
          }),
        );
      }
    },

    async testConnection({ config: rawConfig, to }) {
      const resolved = resolveTwilioConfig({ input: rawConfig });
      if (!resolved.ok) return { ok: false, message: resolved.message };
      const config: TwilioConfig = resolved.config;
      try {
        const target = to.trim();
        if (target === "") {
          const account = await rest.fetchAccount({ config });
          return {
            ok: account.status === "active",
            message: `Twilio accepted the credentials for ${describeConfig({ config })} (account status: ${account.status}). No call was placed.`,
          };
        }
        const { sid } = await rest.createCall({
          config,
          args: {
            to: target,
            from: config.fromNumber,
            twiml: sayOnceTwiml({
              text: TEST_SENTENCE,
              language: twilioLanguage({ locale: "en" }),
              voice: config.sayVoice,
            }),
            timeoutSeconds: config.ringTimeoutSeconds,
          },
        });
        return {
          ok: true,
          message: `Test call placed (${sid}). Answer it to hear one sentence.`,
        };
      } catch (error) {
        return { ok: false, message: extractErrorMessage(error) };
      }
    },
  };
}
