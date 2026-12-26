import { createBackendPlugin } from "@checkstack/backend-api";
import {
  speechLibraryExtensionPoint,
  ttsEngineExtensionPoint,
} from "@checkstack/voice-backend-api";
import { fliteEntry } from "./entries";
import { createFliteEngine } from "./flite-engine";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Flite (CMU) text to speech: a tiny, permissively licensed English fallback
 * voice installed from the speech library on request. Registers ONLY through
 * the public extension points of voice-backend-api.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        const registration = env
          .getExtensionPoint(speechLibraryExtensionPoint)
          .register({ entry: fliteEntry });
        env.getExtensionPoint(ttsEngineExtensionPoint).register(
          createFliteEngine({
            program: () => registration.localProgram(),
          }),
        );
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
export { fliteEntry, FLITE_ENTRY_ID } from "./entries";
export {
  createFliteEngine,
  FLITE_MISSING_REASON,
  type FliteRuntime,
} from "./flite-engine";
