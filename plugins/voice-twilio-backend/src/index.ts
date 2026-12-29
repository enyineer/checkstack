import { coreServices, createBackendPlugin } from "@checkstack/backend-api";
import {
  speechLibraryExtensionPoint,
  voiceProviderExtensionPoint,
  voiceProviderHostRef,
} from "@checkstack/voice-backend-api";
import { pluginMetadata } from "./plugin-metadata";
import { createTwilioVoiceProvider } from "./provider";
import { twilioSpeechEntry } from "./speech-entry";
import * as schema from "./schema";
import { CALL_ROW_RETENTION_MS, createTwilioCallStore } from "./store";
import { createWebhookHandler, MAX_WEBHOOK_BODY_BYTES } from "./webhook";

/** Hourly: drop call rows past their retention. */
export const pruneCallsJob = {
  id: "prune-calls",
  label: "Delete old Twilio calls",
  intervalSeconds: 3600,
} as const;

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      schema,
      deps: {
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        host: voiceProviderHostRef,
        advisoryLock: coreServices.advisoryLock,
      },
      init: async ({ database, rpc, logger, host, advisoryLock }) => {
        const store = createTwilioCallStore({ db: database, advisoryLock });

        env
          .getExtensionPoint(voiceProviderExtensionPoint)
          .register(createTwilioVoiceProvider({ store }));
        env
          .getExtensionPoint(speechLibraryExtensionPoint)
          .register({ entry: twilioSpeechEntry });

        // Twilio's webhooks: signature-verified inside the handler, not by the
        // platform's session auth (Twilio has no session).
        rpc.registerHttpHandler({
          handler: createWebhookHandler({
            store,
            host,
            logger: {
              warn: (message) => logger.warn(message),
              debug: (message) => logger.debug(message),
            },
          }),
          path: "/hooks",
          maxBodyBytes: MAX_WEBHOOK_BODY_BYTES,
        });

        env.registerJob({
          ...pruneCallsJob,
          run: async () => {
            await store.prune({
              before: new Date(Date.now() - CALL_ROW_RETENTION_MS),
            });
          },
        });

        logger.debug("Twilio phone provider registered.");
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
export { twilioConfigSchema, type TwilioConfig } from "./config";
export { computeTwilioSignature, validateTwilioSignature } from "./signature";
export { createTwilioVoiceProvider } from "./provider";
export { TWILIO_ENTRY_ID, twilioSpeechEntry } from "./speech-entry";
