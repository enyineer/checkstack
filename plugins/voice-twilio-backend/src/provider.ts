import { extractErrorMessage, Versioned } from "@checkstack/common";
import type { VoiceProvider } from "@checkstack/voice-backend-api";
import type { CallEvent, CallFailure } from "@checkstack/voice-common";
import {
  describeConfig,
  resolveTwilioConfig,
  twilioConfigSchema,
  webhookUrl,
  type TwilioConfig,
} from "./config";
import { TWILIO_LOCAL_PROVIDER_ID, WEBHOOK_PATH } from "./plugin-metadata";
import {
  createTwilioRestClient,
  TwilioApiError,
  type TwilioRestClient,
} from "./rest";
import {
  inactiveAccountFailure,
  requestFailure,
  setupFailure,
} from "./failure";
import type { TwilioCallStore } from "./store";
import { sayOnceTwiml, twilioLanguage } from "./twiml";

const TEST_SENTENCE =
  "This is a test call from Checkstack. Voice calls are working. Goodbye.";

export interface TwilioProviderDeps {
  store: TwilioCallStore;
  /** Replaceable for tests; defaults to the real Twilio REST API. */
  rest?: TwilioRestClient;
  now?: () => Date;
  /** Wait before asking Twilio a second time about an unconfirmed call. */
  reconcileDelayMs?: number;
}

/** Twilio's clock may differ from this server's. */
const CLOCK_SKEW_MS = 60_000;

/** Twilio said no: the call was certainly not created. */
function isRefusal({ error }: { error: unknown }): boolean {
  return (
    error instanceof TwilioApiError &&
    error.status >= 400 &&
    error.status < 500
  );
}

function failed({
  callId,
  at,
  failure,
}: {
  callId: string;
  at: Date;
  failure: CallFailure;
}): CallEvent {
  return { type: "failed", callId, at: at.toISOString(), failure };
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
  reconcileDelayMs = 5000,
}: TwilioProviderDeps): VoiceProvider {
  /**
   * Ask Twilio whether it has a call whose creation was never confirmed, so it
   * is neither dialed a second time nor counted as failed while it rings.
   * `unknown`: Twilio could not be asked.
   */
  async function reconcile({
    config,
    to,
    callId,
    since,
  }: {
    config: TwilioConfig;
    to: string;
    callId: string;
    since: Date;
  }): Promise<"placed" | "absent" | "unknown"> {
    try {
      for (const delayMs of [0, reconcileDelayMs]) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        const calls = await rest.listCalls({
          config,
          to,
          from: config.fromNumber,
        });
        for (const call of calls) {
          if (call.createdAt.getTime() < since.getTime() - CLOCK_SKEW_MS)
            continue;
          if (await store.hasSid({ callSid: call.sid })) continue;
          await store.setSid({ callId, callSid: call.sid });
          return "placed";
        }
      }
      return "absent";
    } catch {
      return "unknown";
    }
  }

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
            failure: setupFailure(resolved.message),
          }),
        );
        return;
      }
      const config = resolved.config;

      // `placeCall` is idempotent on the call id: a call Twilio already has is
      // never created again. One whose creation was never confirmed (it might
      // be ringing a phone) is looked up at Twilio; when Twilio cannot be
      // asked it stays open for its webhooks, or the platform's stuck-call
      // sweep, to decide.
      const { created, row } = await store.begin({ callId: request.callId });
      const settleUnconfirmed = async ({
        failure,
      }: {
        failure: CallFailure;
      }) => {
        const found = await reconcile({
          config,
          to: request.to,
          callId: request.callId,
          since: row.createdAt,
        });
        if (found !== "absent") return;
        await onEvent(failed({ callId: request.callId, at: now(), failure }));
      };
      if (!created) {
        if (row.callSid === null) {
          await settleUnconfirmed({
            failure: {
              cause: "unknown",
              message:
                "Placing the call was interrupted before Twilio received it",
            },
          });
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
        const failure = requestFailure({ error });
        // A timeout or a server error says nothing about the call.
        if (!isRefusal({ error })) {
          await settleUnconfirmed({ failure });
          return;
        }
        await onEvent(failed({ callId: request.callId, at: now(), failure }));
      }
    },

    async testConnection({ config: rawConfig, to }) {
      const resolved = resolveTwilioConfig({ input: rawConfig });
      if (!resolved.ok) {
        return {
          ok: false,
          message: resolved.message,
          failure: setupFailure(resolved.message),
        };
      }
      const config: TwilioConfig = resolved.config;
      try {
        const target = to.trim();
        if (target === "") {
          const account = await rest.fetchAccount({ config });
          const message = `Twilio accepted the credentials for ${describeConfig({ config })} (account status: ${account.status}). No call was placed.`;
          return account.status === "active"
            ? { ok: true, checked: "sign-in", message }
            : {
                ok: false,
                message,
                failure: inactiveAccountFailure({ status: account.status }),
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
          checked: "call",
          message: `Test call placed (${sid}). Answer it to hear one sentence.`,
        };
      } catch (error) {
        return {
          ok: false,
          message: extractErrorMessage(error),
          failure: requestFailure({ error }),
        };
      }
    },
  };
}
