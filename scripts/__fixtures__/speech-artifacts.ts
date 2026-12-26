/**
 * The REAL artifacts the speech smoke test downloads from the internet
 * (`scripts/speech-artifacts-smoke.it.test.ts`). Every URL is pinned to an
 * immutable location (a Hugging Face commit, an Alpine release) so the
 * checksum never drifts. Nothing here is vendored or executed: the files are
 * fetched at test time, stored, read back and hashed.
 *
 * Re-pin by downloading the file once and running `shasum -a 256` on it.
 */
export interface SpeechArtifact {
  /** Short id used in logs and object names. */
  id: string;
  /** What the artifact is for. */
  purpose: "speech-to-text model" | "text-to-speech engine";
  /** The canonical (upstream) URL. */
  url: string;
  /** Lower-case hex SHA-256 of the file. */
  sha256: string;
  /** Size in bytes. */
  size: number;
  license: string;
  /** Where the artifact comes from, for the report. */
  source: string;
}

export const HF_COMMIT = "5359861c739e955e79d9a303bcbc70fb988958b1";
/** Alpine release the runtime image is based on (`oven/bun:1.5.0-alpine`). */
export const ALPINE_VERSION = "v3.24";
/** The Alpine architecture of the amd64 release image. */
export const ALPINE_ARCH = "x86_64";

export const SPEECH_ARTIFACTS: readonly SpeechArtifact[] = [
  {
    id: "whisper-tiny-en",
    purpose: "speech-to-text model",
    url: `https://huggingface.co/ggerganov/whisper.cpp/resolve/${HF_COMMIT}/ggml-tiny.en.bin`,
    sha256: "921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f",
    size: 77_704_715,
    license: "MIT (whisper.cpp model weights, OpenAI Whisper)",
    source: "Hugging Face ggerganov/whisper.cpp, pinned to a commit",
  },
  {
    id: "espeak-ng-apk",
    purpose: "text-to-speech engine",
    url: `https://dl-cdn.alpinelinux.org/alpine/${ALPINE_VERSION}/community/${ALPINE_ARCH}/espeak-ng-1.52.0-r1.apk`,
    sha256: "7c3fdfab20ccd2e5f9fd146599cac2d63f6bfb9f2369fa103bde12763bd5413e",
    size: 9_394_030,
    license:
      "GPL-3.0-or-later (downloaded at runtime on request, never vendored)",
    source:
      "Alpine Linux community repository (includes the espeak-ng voice data)",
  },
];
