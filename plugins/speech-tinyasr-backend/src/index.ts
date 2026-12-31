import { createBackendPlugin } from "@checkstack/backend-api";
import {
  speechLibraryExtensionPoint,
  speechToTextEngineExtensionPoint,
} from "@checkstack/voice-backend-api";
import { tinyasrEntry } from "./entries";
import { pluginMetadata } from "./plugin-metadata";
import {
  createTinyasrEngine,
  locateTinyasr,
  TINYASR_MISSING_REASON,
} from "./tinyasr-engine";
import { createPackPool } from "./pack-process";

/**
 * TinyASR speech recognition: the language packs are installed from the speech
 * library, `checkstack-tinyasr` runs as a subprocess. Registers ONLY through
 * the public extension points of voice-backend-api.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    const pool = createPackPool({ command: locateTinyasr });
    env.registerCleanup({
      name: "speech programs",
      run: async () => pool.stopAll(),
    });
    env.registerInit({
      deps: {},
      init: async () => {
        const library = env.getExtensionPoint(speechLibraryExtensionPoint);
        const engines = env.getExtensionPoint(speechToTextEngineExtensionPoint);
        const registration = library.register({
          entry: tinyasrEntry,
          engineProblem: () =>
            locateTinyasr() ? undefined : TINYASR_MISSING_REASON,
        });
        engines.register(
          createTinyasrEngine({
            files: () => registration.localFiles(),
            pool,
          }),
        );
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
export {
  tinyasrEntry,
  TINYASR_ENTRY_ID,
  TINYASR_LIBRARY_PACKS,
  TINYASR_VAD_ARTIFACT_ID,
  PREFERRED_PACKS,
} from "./entries";
export {
  createTinyasrEngine,
  locateTinyasr,
  TINYASR_MISSING_REASON,
  TINYASR_PACK_MISSING_REASON,
  type TinyasrEngineOptions,
} from "./tinyasr-engine";
export { TINYASR_PACKS, TINYASR_MODEL_REVISION } from "./pack-data";
