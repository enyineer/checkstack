import { coreServices, createBackendPlugin } from "@checkstack/backend-api";
import {
  speechLibraryExtensionPoint,
  ttsEngineExtensionPoint,
  type SpeechLibraryExtensionPoint,
} from "@checkstack/voice-backend-api";
import { kittenEntry, kokoroEntry, kokoroGermanEntry } from "./entries";
import { createEspeakPhonemizer } from "./espeak-phonemizer";
import {
  KOKORO_REQUIRES_ENTRY,
  kittenSpec,
  kokoroGermanSpec,
  kokoroSpec,
} from "./models";
import { createOnnxTtsEngine } from "./onnx-tts-engine";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Natural text to speech voices on the CPU: Kokoro and Kitten TTS over
 * onnxruntime-web (WebAssembly) with misaki-js (Apache-2.0) for phonemes.
 * Registers ONLY through the public extension points of voice-backend-api:
 * the library entries (pinned downloads, licenses, voices, requirements) and
 * the engines. Streaming, caching, normalization and pronunciations are
 * platform features that work for any engine.
 */
/** Other languages: the eSpeak NG program of the library, run as a separate process. */
function espeakOf({
  registration,
}: {
  registration: ReturnType<SpeechLibraryExtensionPoint["register"]>;
}) {
  return () =>
    registration.localProgramOf({ entryId: KOKORO_REQUIRES_ENTRY });
}

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { logger: coreServices.logger },
      init: async ({ logger }) => {
        const library = env.getExtensionPoint(speechLibraryExtensionPoint);
        const engines = env.getExtensionPoint(ttsEngineExtensionPoint);
        for (const { entry, spec, needsEspeak } of [
          { entry: kokoroEntry, spec: kokoroSpec },
          { entry: kittenEntry, spec: kittenSpec },
          {
            entry: kokoroGermanEntry,
            spec: kokoroGermanSpec,
            // Every voice of it needs the program, so the engine is not ready without.
            needsEspeak: true,
          },
        ]) {
          const registration = library.register({ entry });
          const program = espeakOf({ registration });
          engines.register(
            createOnnxTtsEngine({
              spec,
              files: async () =>
                needsEspeak && !(await program())
                  ? undefined
                  : registration.localFiles(),
              missingReason: `${entry.meta.label} is not installed${needsEspeak ? ", or eSpeak NG is missing" : ""}. An administrator can install it under Voices in the voice call settings.`,
              espeakPhonemize: createEspeakPhonemizer({ program }),
              log: (message) => logger.debug(`[speech-neural] ${message}`),
            }),
          );
        }
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
export {
  kittenEntry,
  kokoroEntry,
  kokoroGermanEntry,
  NEURAL_ENTRIES,
} from "./entries";
export {
  kittenSpec,
  kokoroGermanSpec,
  kokoroSpec,
  KITTEN_ENTRY_ID,
  KOKORO_ENTRY_ID,
  KOKORO_GERMAN_ENTRY_ID,
} from "./models";
export { createOnnxTtsEngine, type OnnxTtsEngine } from "./onnx-tts-engine";
