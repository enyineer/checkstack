/**
 * The whisper models the speech library offers: pinned, never baked into the
 * image. They are the artifacts of the `whisper-cpp` library entry (see
 * `library/entries.ts`), installed by the library's reconciler on an
 * administrator's request and verified against the pinned SHA-256 and size.
 *
 * Two families: the English-only models (the default) and the multilingual
 * ones, which also understand German and serve English and German flows on
 * one server. The URLs are pinned to a commit
 * of the official `ggerganov/whisper.cpp` Hugging Face repository (not `main`),
 * so the bytes behind them cannot change; the checksum is the second line of
 * defense.
 *
 * - `small.en` (~488 MB): the more accurate one. Measured on an Apple M2 Max
 *   without GPU, a 3 s answer takes about 2.6 s with 4 threads but 5-6 s with 2
 *   and 11 s with 1: it needs about 4 free cores to stay inside a call's
 *   response budget.
 * - `base.en` (~148 MB): about 3x faster (1-2 s on 2 threads). Less accurate on
 *   unusual words, which the step's phrase hints and the key fallback absorb.
 *   The choice for small servers.
 *
 * Multilingual, measured on German phone audio (8 kHz) with 4 threads: `base`
 * takes about 1.0 s per answer and 370 MB, `small` 2.7 s and 880 MB,
 * `small` quantized (q5_1) 2.3 s and 580 MB.
 */
export interface SpeechModelDefinition {
  id: string;
  fileName: string;
  url: string;
  sha256: string;
  sizeBytes: number;
  /** Human text for the settings page. */
  label: string;
  /** One line on the trade-off, for the model picker. */
  description: string;
  /** CPU cores the model needs to answer inside a call's budget. */
  minCpuCores: number;
  /** Understands many languages, not only English. */
  multilingual: boolean;
}

/** CPU cores `small.en` needs to answer inside a call's budget (see above). */
export const SMALL_MODEL_MIN_CORES = 4;

const WHISPER_REPO_COMMIT = "5359861c739e955e79d9a303bcbc70fb988958b1";
const whisperUrl = (file: string) =>
  `https://huggingface.co/ggerganov/whisper.cpp/resolve/${WHISPER_REPO_COMMIT}/${file}`;

export const WHISPER_SMALL_EN: SpeechModelDefinition = {
  id: "whisper-small.en",
  fileName: "ggml-small.en.bin",
  url: whisperUrl("ggml-small.en.bin"),
  sha256: "c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d",
  sizeBytes: 487_614_201,
  label: "Whisper small, English only",
  description:
    "More accurate. Needs about 4 free CPU cores to answer within a few seconds.",
  minCpuCores: SMALL_MODEL_MIN_CORES,
  multilingual: false,
};

export const WHISPER_BASE_EN: SpeechModelDefinition = {
  id: "whisper-base.en",
  fileName: "ggml-base.en.bin",
  url: whisperUrl("ggml-base.en.bin"),
  sha256: "a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002",
  sizeBytes: 147_964_211,
  label: "Whisper base, English only",
  description:
    "About 3 times faster and 3 times smaller. The choice for servers with 1 or 2 CPU cores.",
  minCpuCores: 1,
  multilingual: false,
};

export const WHISPER_TINY_EN: SpeechModelDefinition = {
  id: "whisper-tiny.en",
  fileName: "ggml-tiny.en.bin",
  url: whisperUrl("ggml-tiny.en.bin"),
  sha256: "921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f",
  sizeBytes: 77_704_715,
  label: "Whisper tiny, English only",
  description:
    "Smallest and fastest. Good for short fixed answers on a single core; makes more mistakes on unusual words.",
  minCpuCores: 1,
  multilingual: false,
};

export const WHISPER_BASE: SpeechModelDefinition = {
  id: "whisper-base",
  fileName: "ggml-base.bin",
  url: whisperUrl("ggml-base.bin"),
  sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
  sizeBytes: 147_951_465,
  label: "Whisper base, many languages",
  description:
    "Understands English and German. About 1 second per answer on 4 CPU cores.",
  minCpuCores: 1,
  multilingual: true,
};

export const WHISPER_SMALL_Q5: SpeechModelDefinition = {
  id: "whisper-small-q5_1",
  fileName: "ggml-small-q5_1.bin",
  url: whisperUrl("ggml-small-q5_1.bin"),
  sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
  sizeBytes: 190_085_487,
  label: "Whisper small (compressed), many languages",
  description:
    "Understands English and German, better with unusual words than base. Needs about 4 free CPU cores.",
  minCpuCores: SMALL_MODEL_MIN_CORES,
  multilingual: true,
};

export const WHISPER_SMALL: SpeechModelDefinition = {
  id: "whisper-small",
  fileName: "ggml-small.bin",
  url: whisperUrl("ggml-small.bin"),
  sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
  sizeBytes: 487_601_967,
  label: "Whisper small, many languages",
  description:
    "The most accurate for German. Needs about 4 free CPU cores and 0.9 GB of memory.",
  minCpuCores: SMALL_MODEL_MIN_CORES,
  multilingual: true,
};

/**
 * The models an administrator can choose from. English only ones first (they
 * are the default of a new install), then the multilingual ones.
 */
export const SPEECH_MODELS: readonly SpeechModelDefinition[] = [
  WHISPER_SMALL_EN,
  WHISPER_BASE_EN,
  WHISPER_TINY_EN,
  WHISPER_BASE,
  WHISPER_SMALL_Q5,
  WHISPER_SMALL,
];
