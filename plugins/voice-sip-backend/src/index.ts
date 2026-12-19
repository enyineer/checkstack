import { coreServices, createBackendPlugin } from "@checkstack/backend-api";
import { voiceProviderExtensionPoint } from "@checkstack/voice-backend-api";
import { createSipVoiceProvider } from "./provider";
import { pluginMetadata } from "./plugin-metadata";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {
        logger: coreServices.logger,
      },
      init: async ({ logger }) => {
        logger.debug("📞 Registering the SIP voice provider...");
        env.getExtensionPoint(voiceProviderExtensionPoint).register(
          createSipVoiceProvider({
            logger: {
              debug: (message) => logger.debug(message),
              warn: (message) => logger.warn(message),
            },
          }),
        );
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
export { sipConfigSchema, type SipConfig } from "./config";
export { createSipVoiceProvider } from "./provider";
