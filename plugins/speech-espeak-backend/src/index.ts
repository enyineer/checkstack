import { createBackendPlugin } from "@checkstack/backend-api";
import {
  speechLibraryExtensionPoint,
  ttsEngineExtensionPoint,
} from "@checkstack/voice-backend-api";
import { espeakEntry } from "./entries";
import { createEspeakEngine } from "./espeak-engine";
import { pluginMetadata } from "./plugin-metadata";

/**
 * espeak-ng text to speech (GPL-3.0): installed from the speech library on
 * request and run as a separate program, never part of the image. A binary
 * already on the server (`ESPEAK_NG_PATH` or the PATH) is used as a fallback.
 * Registers ONLY through the public extension points of voice-backend-api.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        const registration = env
          .getExtensionPoint(speechLibraryExtensionPoint)
          .register({ entry: espeakEntry });
        env
          .getExtensionPoint(ttsEngineExtensionPoint)
          .register(
            createEspeakEngine({ program: () => registration.localProgram() }),
          );
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
export { espeakEntry, ESPEAK_ENTRY_ID } from "./entries";
export {
  createEspeakEngine,
  espeakVoiceFor,
  systemEspeakBinary,
  ESPEAK_MISSING_REASON,
  type EspeakRuntime,
} from "./espeak-engine";
