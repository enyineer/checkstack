import { coreServices, createBackendPlugin } from "@checkstack/backend-api";
import {
  speechLibraryExtensionPoint,
  ttsEngineExtensionPoint,
} from "@checkstack/voice-backend-api";
import { kittenEntry, kokoroEntry, piperEntry } from "./entries";
import { createEspeakPhonemizer } from "./espeak-phonemizer";
import { KOKORO_REQUIRES_ENTRY, kittenSpec, kokoroSpec } from "./models";
import { createOnnxTtsEngine } from "./onnx-tts-engine";
import { createPiperEngine } from "./piper-engine";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Natural text to speech voices on the CPU: Kokoro and Kitten TTS over
 * onnxruntime-web (WebAssembly) with misaki-js (Apache-2.0) for phonemes.
 * Registers ONLY through the public extension points of voice-backend-api:
 * the library entries (pinned downloads, licenses, voices, requirements) and
 * the engines. Streaming, caching, normalization and pronunciations are
 * platform features that work for any engine.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { logger: coreServices.logger },
      init: async ({ logger }) => {
        const library = env.getExtensionPoint(speechLibraryExtensionPoint);
        const engines = env.getExtensionPoint(ttsEngineExtensionPoint);
        for (const { entry, spec } of [
          { entry: kokoroEntry, spec: kokoroSpec },
          { entry: kittenEntry, spec: kittenSpec },
        ]) {
          const registration = library.register({ entry });
          engines.register(
            createOnnxTtsEngine({
              spec,
              files: () => registration.localFiles(),
              missingReason: `${entry.meta.label} is not installed. An administrator can install it under Voices in the voice call settings.`,
              // Other languages: the eSpeak NG program of the library, run as a separate process.
              espeakPhonemize: createEspeakPhonemizer({
                program: () =>
                  registration.localProgramOf({
                    entryId: KOKORO_REQUIRES_ENTRY,
                  }),
              }),
              log: (message) => logger.debug(`[speech-neural] ${message}`),
            }),
          );
        }
        const piper = library.register({ entry: piperEntry });
        engines.register(
          createPiperEngine({
            files: () => piper.localFiles(),
            missingReason: `${piperEntry.meta.label} is not installed. An administrator can install it under Voices in the voice call settings.`,
            phonemize: createEspeakPhonemizer({
              notation: "espeak",
              program: () =>
                piper.localProgramOf({ entryId: KOKORO_REQUIRES_ENTRY }),
            }),
            log: (message) => logger.debug(`[speech-neural] ${message}`),
          }),
        );
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
export {
  kittenEntry,
  kokoroEntry,
  piperEntry,
  NEURAL_ENTRIES,
} from "./entries";
export { PIPER_ENTRY_ID, PIPER_VOICES } from "./piper-voices";
export { createPiperEngine, type PiperEngineOptions } from "./piper-engine";
export {
  kittenSpec,
  kokoroSpec,
  KITTEN_ENTRY_ID,
  KOKORO_ENTRY_ID,
} from "./models";
export { createOnnxTtsEngine, type OnnxTtsEngine } from "./onnx-tts-engine";
