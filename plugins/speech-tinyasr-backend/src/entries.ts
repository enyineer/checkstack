import type {
  SpeechArtifact,
  SpeechLibraryEntry,
  SpeechPack,
} from "@checkstack/voice-backend-api";
import { languageTagsOf } from "./languages";
import {
  TINYASR_MODEL_REVISION,
  TINYASR_PACKS,
  TINYASR_VAD,
  type TinyasrFile,
  type TinyasrPackData,
} from "./pack-data";

/** PERSISTED (desired-state rows and preferences reference it): never rename. */
export const TINYASR_ENTRY_ID = "tinyasr";
/** The shared file, installed with the first pack. */
export const TINYASR_VAD_ARTIFACT_ID = "silero-vad";

const MODELS_URL = `https://huggingface.co/TelegramMessenger/TinyASR/resolve/${TINYASR_MODEL_REVISION}/models`;

/** Which pack is the first choice for a language that several packs have. */
export const PREFERRED_PACKS: Record<string, string> = {
  // Clearly fewer mistakes in English than the pack with Spanish and Italian.
  en: "en-ru-uk",
  bn: "bn",
  fa: "fa",
};

const artifactOf = ({
  id,
  file,
  license,
  label,
}: {
  label?: string;
  id: string;
  file: TinyasrFile;
  license: SpeechArtifact["license"];
}): SpeechArtifact => {
  const source = {
    url: `${MODELS_URL}/${file.fileName}.gz`,
    sha256: file.sha256,
    size: file.size,
  };
  return {
    id,
    ...(label === undefined ? {} : { label }),
    kind: "gz",
    fileName: file.fileName,
    unpackedBytes: file.unpackedSize,
    sources: { "linux-x64": source, "linux-arm64": source },
    license,
  };
};

const MODEL_LICENSE = {
  spdx: "Apache-2.0",
  url: "https://huggingface.co/TelegramMessenger/TinyASR",
};
const VAD_LICENSE = {
  spdx: "MIT",
  url: "https://github.com/snakers4/silero-vad/blob/master/LICENSE",
};

const languageNames = new Intl.DisplayNames(["en"], {
  type: "language",
  languageDisplay: "standard",
});
const list = new Intl.ListFormat("en", { type: "conjunction" });

/** "French and German". */
export function packLabel({ pack }: { pack: TinyasrPackData }): string {
  return list.format(
    languageTagsOf({ codes: pack.codes }).map(
      (tag) => languageNames.of(tag) ?? tag,
    ),
  );
}

export const TINYASR_LIBRARY_PACKS: SpeechPack[] = TINYASR_PACKS.map((pack) => {
  const languages = languageTagsOf({ codes: pack.codes });
  return {
    id: pack.id,
    label: packLabel({ pack }),
    languages,
    artifactIds: [pack.id],
    preferredFor: languages.filter(
      (language) => PREFERRED_PACKS[language] === pack.id,
    ),
  };
});

const ALL_LANGUAGES = [
  ...new Set(TINYASR_LIBRARY_PACKS.flatMap((pack) => pack.languages)),
].toSorted();

export const tinyasrEntry: SpeechLibraryEntry = {
  meta: {
    id: TINYASR_ENTRY_ID,
    label: "TinyASR",
    kind: "stt",
    setup: "install",
    quality: "Fast, many languages",
    summary:
      "Understands spoken answers while the person is still speaking. Runs on your own servers.",
    requirements: {
      cpuCores: 1,
      ramMb: 256,
      diskMb: 100,
      gpu: "none",
      arches: ["x64", "arm64"],
    },
    latency: "The answer is understood well under a second after it ends",
    languages: {
      kind: "many",
      count: ALL_LANGUAGES.length,
      tags: ALL_LANGUAGES,
    },
    cost: "Free",
    privacy: "Audio stays on your servers.",
    pros: [
      "Very fast, on one processor core",
      "Many languages; add only the ones you need",
      "No account or key",
    ],
    cons: [
      "Whisper understands English product names better",
      "Each language pack uses about 100 MB of memory while calls run",
    ],
    licenses: [
      {
        spdx: "Apache-2.0",
        scope:
          "The speech recognition engine (built into Checkstack) and its language packs",
        url: "https://github.com/dkaraush/tinyasr/blob/main/LICENSE",
      },
      {
        spdx: "CC-BY-3.0",
        scope: "The recordings the language packs learned from (YODAS)",
        url: "https://huggingface.co/datasets/espnet/yodas",
      },
      {
        spdx: "MIT",
        scope: "Silero voice activity detection",
        url: VAD_LICENSE.url,
      },
    ],
    installOnRequest: true,
    recommendedRank: 10,
  },
  artifacts: [
    artifactOf({
      id: TINYASR_VAD_ARTIFACT_ID,
      label: "Speech and silence detection",
      file: TINYASR_VAD,
      license: VAD_LICENSE,
    }),
    ...TINYASR_PACKS.map((pack) =>
      artifactOf({ id: pack.id, file: pack, license: MODEL_LICENSE }),
    ),
  ],
  packs: TINYASR_LIBRARY_PACKS,
};
