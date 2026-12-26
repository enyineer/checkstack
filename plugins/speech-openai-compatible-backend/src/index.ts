import { createBackendPlugin } from "@checkstack/backend-api";
import { outboundNetworkRef } from "@checkstack/outbound-proxy-backend-api";
import {
  speechLibraryExtensionPoint,
  speechToTextEngineExtensionPoint,
  ttsEngineExtensionPoint,
} from "@checkstack/voice-backend-api";
import { OPENAI_COMPATIBLE_ENTRIES } from "./entries";
import { createRemoteSttEngine, createRemoteTtsEngine } from "./engines";
import { pluginMetadata } from "./plugin-metadata";
import { testRemoteServer } from "./remote";

/**
 * Speech servers that speak the OpenAI audio protocol (`/audio/speech`,
 * `/audio/transcriptions`): the OpenAI cloud and a self-hosted server. Both are
 * connection entries of the speech library; each gets a text to speech and a
 * speech to text engine. All HTTP goes through the platform's outbound network.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { network: outboundNetworkRef },
      init: async ({ network }) => {
        const library = env.getExtensionPoint(speechLibraryExtensionPoint);
        const tts = env.getExtensionPoint(ttsEngineExtensionPoint);
        const stt = env.getExtensionPoint(speechToTextEngineExtensionPoint);
        const fetchFn = network.externalFetch({
          userAgent: "Checkstack-voice",
          timeoutMs: 30_000,
        });
        for (const entry of OPENAI_COMPATIBLE_ENTRIES) {
          const registration = library.register({
            entry,
            testConnection: ({ connection }) =>
              testRemoteServer({
                config: connection,
                fetchFn,
                wantTts: true,
                wantStt: true,
              }),
          });
          const options = {
            entryId: entry.meta.id,
            displayName: entry.meta.label,
            connection: () => registration.connection(),
            fetchFn,
          };
          tts.register(createRemoteTtsEngine(options));
          stt.register(createRemoteSttEngine(options));
        }
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
export {
  OPENAI_BASE_URL,
  OPENAI_COMPATIBLE_ENTRIES,
  OPENAI_ENTRY_ID,
  openAiEntry,
  SELF_HOSTED_ENTRY_ID,
  selfHostedEntry,
} from "./entries";
export {
  createRemoteSttEngine,
  createRemoteTtsEngine,
  NOT_CONFIGURED,
  type ConnectionSource,
  type RemoteEngineOptions,
} from "./engines";
export {
  synthesizeRemote,
  testRemoteServer,
  transcribeRemote,
  type RemoteFetch,
  type RemoteSpeechConfig,
} from "./remote";
export { wavForWhisper } from "./wav";
