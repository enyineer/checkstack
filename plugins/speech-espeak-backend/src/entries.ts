import type {
  SpeechArtifact,
  SpeechLibraryEntry,
} from "@checkstack/voice-backend-api";

export const ESPEAK_ENTRY_ID = "espeak-ng";

const ALPINE = "https://dl-cdn.alpinelinux.org/alpine/v3.24";
const ALPINE_PKG_LICENSES = "https://pkgs.alpinelinux.org/package/v3.24";

function apk({
  id,
  repo,
  file,
  x64,
  arm64,
  spdx,
  pkg,
}: {
  id: string;
  repo: "main" | "community";
  file: string;
  x64: { sha256: string; size: number };
  arm64: { sha256: string; size: number };
  spdx: string;
  pkg: string;
}): SpeechArtifact {
  return {
    id,
    kind: "apk",
    sources: {
      "linux-x64": { url: `${ALPINE}/${repo}/x86_64/${file}.apk`, ...x64 },
      "linux-arm64": { url: `${ALPINE}/${repo}/aarch64/${file}.apk`, ...arm64 },
    },
    license: { spdx, url: `${ALPINE_PKG_LICENSES}/${repo}/x86_64/${pkg}` },
  };
}

const alsaLib = apk({
  id: "alsa-lib",
  repo: "main",
  file: "alsa-lib-1.2.15.3-r0",
  pkg: "alsa-lib",
  spdx: "LGPL-2.1-or-later",
  x64: {
    sha256: "052de5639df635a03cfae1d7504ed4ed75c4e2d2cfff59efc116bb847c1f4ac4",
    size: 484_935,
  },
  arm64: {
    sha256: "b2fa6d6c13bc17f3e24b94af245fb7943aed7678def1d621154b8b2438e44c68",
    size: 477_905,
  },
});

export const espeakEntry: SpeechLibraryEntry = {
  defaultSpeed: 1,
  defaultSpeedByLanguage: { de: 0.9 },
  meta: {
    id: ESPEAK_ENTRY_ID,
    label: "eSpeak NG",
    kind: "tts",
    setup: "install",
    quality: "Robotic voice",
    summary:
      "A tiny, robotic voice that speaks over 100 languages. For small servers and rare languages.",
    requirements: {
      cpuCores: 1,
      ramMb: 64,
      diskMb: 60,
      gpu: "none",
      arches: ["x64", "arm64"],
    },
    latency: "Well under 1 s for a prompt",
    languages: {
      kind: "many",
      count: 100,
      tags: [
        "ar",
        "bg",
        "ca",
        "cs",
        "cy",
        "da",
        "de",
        "el",
        "en-GB",
        "en-US",
        "es",
        "et",
        "fa",
        "fi",
        "fr",
        "ga",
        "he",
        "hi",
        "hr",
        "hu",
        "id",
        "is",
        "it",
        "ja",
        "ka",
        "ko",
        "lt",
        "lv",
        "nb",
        "nl",
        "pl",
        "pt-BR",
        "pt-PT",
        "ro",
        "ru",
        "sk",
        "sl",
        "sq",
        "sr",
        "sv",
        "sw",
        "th",
        "tr",
        "uk",
        "vi",
        "zh",
      ],
    },
    cost: "Free",
    privacy: "Audio stays on your servers.",
    pros: ["Many languages", "Very small", "Works on 1 CPU core"],
    cons: ["Very robotic voice", "Has its own license to accept"],
    licenses: [
      {
        spdx: "GPL-3.0-or-later",
        scope: "The eSpeak NG voice engine and its language data",
        url: "https://github.com/espeak-ng/espeak-ng/blob/master/COPYING",
      },
      {
        spdx: "GPL-3.0-or-later",
        scope: "A sound library eSpeak NG uses",
        url: "https://github.com/espeak-ng/pcaudiolib/blob/master/COPYING",
      },
      {
        spdx: "LGPL-2.1-or-later",
        scope: "A second sound library (separate, unmodified)",
        url: "https://github.com/alsa-project/alsa-lib/blob/master/COPYING",
      },
    ],
    installOnRequest: true,
    licenseNotice:
      "espeak-ng is licensed GPL-3.0-or-later, which is not compatible with Checkstack's Elastic-2.0 license, so Checkstack does not include it. It is downloaded unmodified from the Alpine package repository to your own server when you install it and runs as a separate program. By installing you accept the GPL-3.0 terms for your use of it.",
  },
  artifacts: [
    alsaLib,
    apk({
      id: "pcaudiolib",
      repo: "community",
      file: "pcaudiolib-1.3-r0",
      pkg: "pcaudiolib",
      spdx: "GPL-3.0-or-later",
      x64: {
        sha256:
          "7ed2c147cfa213f26d9d18fd110173271217cbf6831b34303842306a69bc310f",
        size: 5266,
      },
      arm64: {
        sha256:
          "508e76438cba6d3d511a772d64c9ce62381279fecc09afb0c04f12d4bcce13c8",
        size: 5656,
      },
    }),
    apk({
      id: "espeak-ng",
      repo: "community",
      file: "espeak-ng-1.52.0-r1",
      pkg: "espeak-ng",
      spdx: "GPL-3.0-or-later",
      x64: {
        sha256:
          "7c3fdfab20ccd2e5f9fd146599cac2d63f6bfb9f2369fa103bde12763bd5413e",
        size: 9_394_030,
      },
      arm64: {
        sha256:
          "ea541805ddb2ad13a1b7153b30266270e6de51eaa44001c5a23be56a1abdd333",
        size: 9_398_885,
      },
    }),
  ],
  layout: {
    binary: "usr/bin/espeak-ng",
    libraryDirs: ["usr/lib", "lib"],
    envPaths: { ESPEAK_DATA_PATH: "usr/share/espeak-ng-data" },
  },
};
