import type {
  SpeechArtifact,
  SpeechLibraryEntry,
} from "@checkstack/voice-backend-api";
import {
  KITTEN_ENTRY_ID,
  KITTEN_VOICES,
  KOKORO_ENTRY_ID,
  KOKORO_REQUIRES_ENTRY,
  KOKORO_VOICES,
  kokoroPackVoiceIds,
} from "./models";
import {
  PIPER_BASE,
  PIPER_ENTRY_ID,
  PIPER_LICENSE_URL,
  PIPER_VOICES,
  piperConfigArtifact,
  piperModelArtifact,
} from "./piper-voices";

/**
 * The natural voices this plugin adds to the speech library. Nothing is
 * baked into the image: an administrator installs a voice, and every server
 * downloads the pinned, checksum-verified files into its data volume.
 *
 * LICENSE RULE (Checkstack is Elastic-2.0): every file and library here is
 * Apache-2.0 or MIT; `entries.test.ts` enforces it.
 */

const HF = "https://huggingface.co";
const KOKORO_REVISION = "1939ad2a8e416c0acfeecc08a694d14ef25f2231";
const KITTEN_REVISION = "8e89ae2a718ee4bb893c67d67657e520e6112faf";
const KOKORO_BASE = `${HF}/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/${KOKORO_REVISION}`;
const KITTEN_BASE = `${HF}/KittenML/kitten-tts-2-mini/resolve/${KITTEN_REVISION}`;

/** A model file pinned to one revision of a Hugging Face repository, the same bytes on both platforms. */
function hfFile({
  id,
  fileName,
  url,
  sha256,
  size,
  licenseUrl,
}: {
  id: string;
  fileName: string;
  url: string;
  sha256: string;
  size: number;
  licenseUrl: string;
}): SpeechArtifact {
  return {
    id,
    kind: "file",
    fileName,
    sources: {
      "linux-x64": { url, sha256, size },
      "linux-arm64": { url, sha256, size },
    },
    license: { spdx: "Apache-2.0", url: licenseUrl },
  };
}

const KOKORO_LICENSE_URL = `${HF}/onnx-community/Kokoro-82M-v1.0-ONNX/blob/${KOKORO_REVISION}/README.md`;
const KITTEN_LICENSE_URL = `${HF}/KittenML/kitten-tts-2-mini/blob/${KITTEN_REVISION}/README.md`;

/** The size and checksum of each Kokoro voice file (`voices/<id>.bin`, 522 240 bytes each). */
const KOKORO_VOICE_SHA256: Record<string, string> = {
  af_heart: "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b",
  af_bella: "f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b",
  af_nicole: "cd2191ab31b914ed7b318416b0e4440fdf392ddad9106a060819aa600a64f59a",
  am_michael:
    "1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1",
  am_fenrir: "c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43",
  bf_emma: "669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73",
  bf_isabella:
    "3754352c4aaa46d17f27654ab7518d65b62ad6163a0f55a5f4330c2da2c4e94f",
  bm_george: "c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc",
  bm_fable: "f889083196807b4adb15e9204252165f503b8d33d3982e681c52443c49d798f1",
  ef_dora: "f66ec66bd295acb18372e37008533a9a3228483ccd294e7538d5d9294ac9a532",
  em_alex: "27809e9eafdcbcfff90a3016c697568676531de2a2c39cee29c96c7bd6b83e95",
  ff_siwis: "a35f5675ad08948e326ae75fd0ea16ba5d0042e4f76b5f3d1df77d0a48c54861",
  hf_alpha: "040be6a4425411cc01fda5fd06693c76bfa78572632852bc8cda9c99232ffb56",
  hm_omega: "b02d9222d9ed00ce26b302173a862c2c93f96cc40b5c422b8d14910b9ff34137",
  if_sara: "409b69248798fcdc2542330c76953d230710f19b057e59cb82fdc3c4cf71265c",
  im_nicola: "bc578e510d52a96d6940d46f12e96d7b3df00905dbea075113226d100e6e1ab0",
  pf_dora: "3da7b5b2d91847ebf5646f57631af6ececae3c29a89cd300f06edf9aa6cfe9ee",
  pm_alex: "0175c753f59c54e7fd5a995bedef0c5ff2fb67e0043dd3dcb2ae74ec2acbeb2a",
};

const voiceArtifact = (id: string) => `voice-${id}`;
const KOKORO_ENGLISH_VOICES = kokoroPackVoiceIds({ pack: "english" });
const KOKORO_OTHER_VOICES = kokoroPackVoiceIds({
  pack: "multilingual",
}).filter((id) => !KOKORO_ENGLISH_VOICES.includes(id));

const MISAKI_JS_LICENSE = {
  spdx: "Apache-2.0",
  scope: "Turns English text into sounds (built into Checkstack)",
  url: "https://github.com/CrealikaCom/misaki-js/blob/main/LICENSE",
} as const;
const ONNX_RUNTIME_LICENSE = {
  spdx: "MIT",
  scope: "Runs the voice model (built into Checkstack)",
  url: "https://github.com/microsoft/onnxruntime/blob/main/LICENSE",
} as const;

export const kokoroEntry: SpeechLibraryEntry = {
  meta: {
    id: KOKORO_ENTRY_ID,
    recommendedRank: 10,
    label: "Kokoro",
    kind: "tts",
    setup: "install",
    quality: "Natural voice",
    summary:
      "Voices that sound natural and run on your own servers. No account and no graphics card needed.",
    requirements: {
      cpuCores: 2,
      recommendedCpuCores: 4,
      ramMb: 1200,
      diskMb: 110,
      gpu: "none",
      arches: ["x64", "arm64"],
    },
    latency:
      "The first words after about 1 to 2 s on 4 cores. Fixed prompts of your flows are prepared in advance.",
    languages: { kind: "tags", tags: ["en-US", "en-GB"] },
    cost: "Free",
    privacy: "Audio stays on your servers.",
    pros: [
      "Sounds natural",
      "Free, no account needed",
      "American and British English voices",
    ],
    cons: [
      "Needs about 1.2 GB of memory on each server that speaks",
      "Needs 2 CPU cores, better 4",
      "More languages need the Multilingual choice, which also installs eSpeak NG",
    ],
    licenses: [
      {
        spdx: "Apache-2.0",
        scope: "The Kokoro voice model and its voices",
        url: KOKORO_LICENSE_URL,
      },
      MISAKI_JS_LICENSE,
      ONNX_RUNTIME_LICENSE,
    ],
    installOnRequest: true,
  },
  voices: KOKORO_VOICES.map(({ pack: _pack, ...voice }) => ({
    ...voice,
    artifactId: voiceArtifact(voice.id),
  })),
  // Two language packs, installed one at a time: a variant is its voice files (the first is its own artifact).
  variants: [
    {
      artifactId: voiceArtifact(KOKORO_ENGLISH_VOICES[0]!),
      alsoArtifactIds: KOKORO_ENGLISH_VOICES.slice(1).map((id) =>
        voiceArtifact(id),
      ),
      label: "English (US and UK)",
      description:
        "American and British English voices. Nothing else is downloaded.",
      minCpuCores: 0,
      languages: { kind: "tags", tags: ["en-US", "en-GB"] },
    },
    {
      artifactId: voiceArtifact(KOKORO_OTHER_VOICES[0]!),
      alsoArtifactIds: [
        ...KOKORO_ENGLISH_VOICES,
        ...KOKORO_OTHER_VOICES.slice(1),
      ].map((id) => voiceArtifact(id)),
      label: "Multilingual",
      description:
        "Adds Spanish, French, Italian, Brazilian Portuguese and Hindi voices to the English ones. Also installs eSpeak NG, a separate program that knows how those languages are pronounced.",
      minCpuCores: 0,
      requiresEntries: [KOKORO_REQUIRES_ENTRY],
      languages: {
        kind: "tags",
        tags: ["en-US", "en-GB", "es", "fr-FR", "hi", "it", "pt-BR"],
      },
      notice:
        "eSpeak NG has its own license (GPL-3.0). You read and accept it before the installation.",
    },
  ],
  artifacts: [
    hfFile({
      id: "model",
      fileName: "model_quantized.onnx",
      url: `${KOKORO_BASE}/onnx/model_quantized.onnx`,
      sha256:
        "fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478",
      size: 92_361_116,
      licenseUrl: KOKORO_LICENSE_URL,
    }),
    hfFile({
      id: "tokenizer",
      fileName: "tokenizer.json",
      url: `${KOKORO_BASE}/tokenizer.json`,
      sha256:
        "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34",
      size: 3497,
      licenseUrl: KOKORO_LICENSE_URL,
    }),
    ...KOKORO_VOICES.map((voice) =>
      hfFile({
        id: `voice-${voice.id}`,
        fileName: `${voice.id}.bin`,
        url: `${KOKORO_BASE}/voices/${voice.id}.bin`,
        sha256: KOKORO_VOICE_SHA256[voice.id]!,
        size: 522_240,
        licenseUrl: KOKORO_LICENSE_URL,
      }),
    ),
  ],
};

export const kittenEntry: SpeechLibraryEntry = {
  meta: {
    id: KITTEN_ENTRY_ID,
    label: "Kitten TTS",
    kind: "tts",
    setup: "install",
    quality: "Natural voice",
    summary:
      "Eleven voices that sound natural. Needs slightly less memory than Kokoro.",
    requirements: {
      cpuCores: 2,
      recommendedCpuCores: 4,
      ramMb: 1000,
      diskMb: 100,
      gpu: "none",
      arches: ["x64", "arm64"],
    },
    latency:
      "The first words after about 1 to 2 s on 4 cores. Fixed prompts of your flows are prepared in advance.",
    languages: { kind: "tags", tags: ["en-US"] },
    cost: "Free",
    privacy: "Audio stays on your servers.",
    pros: ["Sounds natural", "Eleven voices", "About 1 GB of memory"],
    cons: [
      "Needs 2 CPU cores, better 4",
      "English only",
      "Newer and less tested than Kokoro",
    ],
    licenses: [
      {
        spdx: "Apache-2.0",
        scope: "The Kitten TTS voice model and its voices",
        url: KITTEN_LICENSE_URL,
      },
      MISAKI_JS_LICENSE,
      ONNX_RUNTIME_LICENSE,
    ],
    installOnRequest: true,
  },
  voices: [...KITTEN_VOICES],
  artifacts: [
    hfFile({
      id: "model",
      fileName: "kitten_tts_2_mini.onnx",
      url: `${KITTEN_BASE}/kitten_tts_2_mini.onnx`,
      sha256:
        "fa821c1cdd8f7fbfdbd5d1cae0a767673871d62696b85af7db059a9bd26b42d2",
      size: 82_711_386,
      licenseUrl: KITTEN_LICENSE_URL,
    }),
    hfFile({
      id: "vocab",
      fileName: "vocab.json",
      url: `${KITTEN_BASE}/vocab.json`,
      sha256:
        "b007200ac2a7973ac25c509f8346815076b9d9f33758cb0bfe4de99e2f58f851",
      size: 1324,
      licenseUrl: KITTEN_LICENSE_URL,
    }),
    hfFile({
      id: "voices",
      fileName: "voices_en.npz",
      url: `${KITTEN_BASE}/voices_en.npz`,
      sha256:
        "5c18573d075f53f6f218c2056dfc84ad10e976e81e23d55e5a7a6adc6e9135a4",
      size: 5_747_328,
      licenseUrl: KITTEN_LICENSE_URL,
    }),
  ],
};

const piperFiles = PIPER_VOICES.flatMap((voice) =>
  [
    { id: piperModelArtifact(voice.id), file: voice.model },
    { id: piperConfigArtifact(voice.id), file: voice.config },
  ].map(({ id, file }) => ({
    id,
    kind: "file" as const,
    fileName: file.path.split("/").at(-1)!,
    sources: {
      "linux-x64": {
        url: `${PIPER_BASE}/${file.path}`,
        sha256: file.sha256,
        size: file.size,
      },
      "linux-arm64": {
        url: `${PIPER_BASE}/${file.path}`,
        sha256: file.sha256,
        size: file.size,
      },
    },
    license: { spdx: "CC0-1.0", url: PIPER_LICENSE_URL },
  })),
);

export const piperEntry: SpeechLibraryEntry = {
  meta: {
    id: PIPER_ENTRY_ID,
    recommendedRank: 1,
    label: "Piper (German)",
    kind: "tts",
    setup: "install",
    quality: "Natural voice",
    summary:
      "A German voice that runs on your own servers. No account and no graphics card needed.",
    requirements: {
      cpuCores: 1,
      recommendedCpuCores: 2,
      ramMb: 500,
      diskMb: 70,
      gpu: "none",
      arches: ["x64", "arm64"],
    },
    latency:
      "The first words after less than a second on 4 cores. Fixed prompts of your flows are prepared in advance.",
    languages: { kind: "tags", tags: ["de-DE"] },
    cost: "Free",
    privacy: "Audio stays on your servers.",
    pros: [
      "Speaks German",
      "Small and fast, about 0.4 GB of memory",
      "Free, no account needed",
    ],
    cons: [
      "German only",
      "Also installs eSpeak NG, a separate program that knows how German is pronounced",
    ],
    licenses: [
      {
        spdx: "CC0-1.0",
        scope: "The Thorsten voice and its training data",
        url: PIPER_LICENSE_URL,
      },
      ONNX_RUNTIME_LICENSE,
    ],
    installOnRequest: true,
  },
  voices: PIPER_VOICES.map(({ id, label, description, language }) => ({
    id,
    label,
    description,
    language,
    artifactId: piperModelArtifact(id),
  })),
  variants: [
    {
      artifactId: piperFiles[0]!.id,
      alsoArtifactIds: piperFiles.slice(1).map((file) => file.id),
      label: "German",
      description:
        "Also installs eSpeak NG, a separate program that knows how German is pronounced.",
      minCpuCores: 0,
      requiresEntries: [KOKORO_REQUIRES_ENTRY],
      notice:
        "eSpeak NG has its own license (GPL-3.0). You read and accept it before the installation.",
    },
  ],
  artifacts: piperFiles,
};

export const NEURAL_ENTRIES: readonly SpeechLibraryEntry[] = [
  kokoroEntry,
  kittenEntry,
  piperEntry,
];
