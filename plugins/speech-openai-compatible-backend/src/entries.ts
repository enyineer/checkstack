import type { SpeechLibraryEntry } from "@checkstack/voice-backend-api";

/** PERSISTED (desired-state rows reference them): never rename. */
export const SELF_HOSTED_ENTRY_ID = "openai-compatible-server";
export const OPENAI_ENTRY_ID = "openai-audio";

/** The API base URL of the OpenAI cloud; the only host the OpenAI entry's key is ever sent to. */
export const OPENAI_BASE_URL = "https://api.openai.com/v1";

const REMOTE_PRIVACY_SELF =
  "Prompts and caller audio go to the server you configure. Keep it on your network.";

export const selfHostedEntry: SpeechLibraryEntry = {
  meta: {
    id: SELF_HOSTED_ENTRY_ID,
    label: "Self-hosted server (OpenAI-compatible)",
    kind: "both",
    setup: "self-hosted",
    summary:
      "Connect a GPU server that offers /v1/audio/speech and /v1/audio/transcriptions, such as faster-whisper-server or a Kokoro server.",
    requirements: {
      cpuCores: 0,
      ramMb: 0,
      diskMb: 0,
      gpu: "recommended",
      arches: [],
    },
    latency: "A few hundred ms with a GPU, seconds on CPU",
    languages: { kind: "depends" },
    cost: "Your own hardware",
    privacy: REMOTE_PRIVACY_SELF,
    pros: [
      "Best quality",
      "Audio stays on your network",
      "Any model you can serve",
    ],
    cons: ["You run and update the server"],
    licenses: [
      {
        spdx: "MIT",
        scope:
          "Only the Checkstack connection code; the server and models you run have their own licenses",
      },
    ],
    installOnRequest: false,
  },
  artifacts: [],
  connection: {
    defaults: { baseUrl: "", model: "", voice: "" },
    placeholders: {
      baseUrl: "http://gpu-box:8000/v1",
      model: "Systran/faster-whisper-small",
      voice: "af_heart",
      secret: "Optional",
    },
  },
};

export const openAiEntry: SpeechLibraryEntry = {
  meta: {
    id: OPENAI_ENTRY_ID,
    label: "OpenAI audio API",
    kind: "both",
    setup: "cloud",
    summary: "OpenAI text to speech and Whisper transcription with an API key.",
    requirements: { cpuCores: 0, ramMb: 0, diskMb: 0, gpu: "none", arches: [] },
    latency: "About 1 s per prompt or answer",
    languages: { kind: "many", count: 50, tags: [] },
    cost: "Pay per use (billed by OpenAI)",
    privacy:
      "Prompt text and caller audio leave your instance and go to OpenAI.",
    pros: ["Natural voices", "No server to run", "Many languages"],
    cons: [
      "Audio leaves your instance",
      "Usage costs",
      "Needs internet access",
    ],
    licenses: [
      {
        spdx: "MIT",
        scope:
          "Only the Checkstack connection code; the service itself is under OpenAI's terms",
      },
    ],
    installOnRequest: false,
  },
  artifacts: [],
  connection: {
    fixedBaseUrl: OPENAI_BASE_URL,
    defaults: {
      baseUrl: OPENAI_BASE_URL,
      model: "gpt-4o-mini-tts",
      voice: "alloy",
    },
    placeholders: {
      model: "gpt-4o-mini-tts",
      voice: "alloy",
      secret: "openai-api-key",
    },
  },
};

export const OPENAI_COMPATIBLE_ENTRIES = [selfHostedEntry, openAiEntry];
