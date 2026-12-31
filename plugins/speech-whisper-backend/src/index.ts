import { createBackendPlugin } from "@checkstack/backend-api";
import {
  speechLibraryExtensionPoint,
  speechToTextEngineExtensionPoint,
} from "@checkstack/voice-backend-api";
import { whisperEntry } from "./entries";
import { pluginMetadata } from "./plugin-metadata";
import {
  bunWhisperRuntime,
  createWhisperEngine,
  WHISPER_MISSING_REASON,
} from "./whisper-engine";

/**
 * whisper.cpp speech recognition: the models are installed from the
 * speech library, `whisper-cli` runs as a subprocess. Registers ONLY through
 * the public extension points of voice-backend-api.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        const library = env.getExtensionPoint(speechLibraryExtensionPoint);
        const engines = env.getExtensionPoint(speechToTextEngineExtensionPoint);
        const registration = library.register({
          entry: whisperEntry,
          engineProblem: () =>
            bunWhisperRuntime.locate() ? undefined : WHISPER_MISSING_REASON,
        });
        engines.register(
          createWhisperEngine({ files: () => registration.localFiles() }),
        );
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
export {
  whisperEntry,
  WHISPER_ENTRY_ID,
  WHISPER_MODEL_ARTIFACTS,
} from "./entries";
export {
  SPEECH_MODELS,
  WHISPER_BASE,
  WHISPER_BASE_EN,
  WHISPER_SMALL,
  WHISPER_SMALL_EN,
  WHISPER_SMALL_Q5,
  WHISPER_TINY_EN,
  type SpeechModelDefinition,
} from "./speech-model";
export {
  bunWhisperRuntime,
  createWhisperEngine,
  parseWhisperJson,
  promptFromHints,
  wavForWhisper,
  WHISPER_MISSING_REASON,
  WHISPER_MODEL_MISSING_REASON,
  type WhisperEngineOptions,
  type WhisperRuntime,
} from "./whisper-engine";
