import type { SpeechLibraryEntry } from "@checkstack/voice-backend-api";

/** PERSISTED (desired-state rows reference them): never rename. */
export const SELF_HOSTED_ENTRY_ID = "openai-compatible-server";
export const OPENAI_ENTRY_ID = "openai-audio";

/** The API base URL of the OpenAI cloud; the only host the OpenAI entry's key is ever sent to. */
export const OPENAI_BASE_URL = "https://api.openai.com/v1";

const REMOTE_PRIVACY_SELF =
  "The texts of your calls and the voices of callers go to the server you enter. Keep it on your own network.";

export const selfHostedEntry: SpeechLibraryEntry = {
  meta: {
    id: SELF_HOSTED_ENTRY_ID,
    label: "Your own speech server",
    kind: "both",
    setup: "self-hosted",
    quality: "Depends on your server",
    summary:
      "Connect a speech server that you run yourself. It must understand the audio requests of the OpenAI API, as faster-whisper-server and Kokoro servers do.",
    requirements: {
      cpuCores: 0,
      ramMb: 0,
      diskMb: 0,
      gpu: "recommended",
      arches: [],
    },
    latency: "Under 1 s with a graphics card, several seconds without",
    languages: { kind: "depends" },
    cost: "Your own hardware",
    privacy: REMOTE_PRIVACY_SELF,
    pros: [
      "As good as the model you choose",
      "Audio stays on your network",
      "Any model you can run",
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
    quality: "Natural voice",
    summary:
      "OpenAI speaks and understands answers for you. You need an API key from OpenAI.",
    requirements: { cpuCores: 0, ramMb: 0, diskMb: 0, gpu: "none", arches: [] },
    latency: "About 1 s per prompt or answer",
    languages: { kind: "many", count: 50, tags: [] },
    cost: "Pay per use (billed by OpenAI)",
    privacy:
      "The texts of your calls and the voices of callers go to OpenAI.",
    pros: ["Natural voices", "No server to run", "Many languages"],
    cons: [
      "Audio leaves your servers",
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
