import type {
  SpeechArtifact,
  SpeechLibraryEntry,
} from "@checkstack/voice-backend-api";
import { SPEECH_MODELS } from "./speech-model";

/** PERSISTED (desired-state rows reference it): never rename. */
export const WHISPER_ENTRY_ID = "whisper-cpp";

export const WHISPER_MODEL_ARTIFACTS: SpeechArtifact[] = SPEECH_MODELS.map(
  (model) => ({
    id: model.id,
    kind: "file" as const,
    fileName: model.fileName,
    sources: {
      "linux-x64": {
        url: model.url,
        sha256: model.sha256,
        size: model.sizeBytes,
      },
      "linux-arm64": {
        url: model.url,
        sha256: model.sha256,
        size: model.sizeBytes,
      },
    },
    license: {
      spdx: "MIT",
      url: "https://huggingface.co/ggerganov/whisper.cpp/blob/main/README.md",
    },
  }),
);

export const whisperEntry: SpeechLibraryEntry = {
  meta: {
    id: WHISPER_ENTRY_ID,
    label: "Whisper",
    kind: "stt",
    setup: "install",
    quality: "Good for short answers",
    summary:
      "Lets calls understand spoken answers. Runs on your own servers.",
    requirements: {
      cpuCores: 2,
      ramMb: 1024,
      diskMb: 500,
      gpu: "none",
      arches: ["x64", "arm64"],
    },
    latency:
      "1 to 2 s per answer with the base model on 2 cores, 3 s with the small model on 4 cores",
    languages: { kind: "tags", tags: ["en"] },
    cost: "Free",
    privacy: "Audio stays on your servers.",
    pros: [
      "Works without internet access",
      "No account or key",
      "Understands English product names well",
    ],
    cons: [
      "Uses CPU cores during calls",
      "German needs one of the models for many languages",
    ],
    licenses: [
      {
        spdx: "MIT",
        scope: "The speech recognition engine (built into Checkstack)",
        url: "https://github.com/ggml-org/whisper.cpp/blob/master/LICENSE",
      },
      {
        spdx: "MIT",
        scope: "The Whisper speech model (by OpenAI)",
        url: "https://github.com/openai/whisper/blob/main/LICENSE",
      },
    ],
    installOnRequest: true,
  },
  artifacts: WHISPER_MODEL_ARTIFACTS,
  // An install holds exactly ONE model; the administrator picks it (and may switch).
  variants: SPEECH_MODELS.map((model) => ({
    artifactId: model.id,
    label: model.label,
    description: model.description,
    minCpuCores: model.minCpuCores,
    languages: model.multilingual
      ? { kind: "many" as const, count: 99, tags: ["en", "de"] }
      : { kind: "tags" as const, tags: ["en"] },
  })),
};
