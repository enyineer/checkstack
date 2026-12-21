import type {
  SpeechArtifact,
  SpeechLibraryEntry,
} from "@checkstack/voice-backend-api";

export const FLITE_ENTRY_ID = "flite";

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

export const fliteEntry: SpeechLibraryEntry = {
  meta: {
    id: FLITE_ENTRY_ID,
    name: "Flite (CMU)",
    kind: "tts",
    setup: "install",
    summary:
      "A small fallback voice for servers with little memory. Robotic but tiny: prefer a natural neural voice when the server can run one.",
    requirements: {
      cpuCores: 1,
      ramMb: 128,
      diskMb: 60,
      gpu: "none",
      arches: ["x64", "arm64"],
    },
    latency: "Well under 1 s for a prompt",
    languages: { kind: "tags", tags: ["en-US"] },
    cost: "Free",
    privacy: "Audio never leaves your instance.",
    pros: ["Permissive license", "Tiny and fast", "Works on 1 CPU core"],
    cons: ["Robotic voice", "English only: the engine has no other languages"],
    licenses: [
      {
        spdx: "BSD-4-Clause",
        scope: "Flite engine and its built-in voices",
        url: "https://github.com/festvox/flite/blob/master/COPYING",
      },
      {
        spdx: "LGPL-2.1-or-later",
        scope:
          "alsa-lib (a separate shared library Flite is linked to; unmodified, downloaded on request)",
        url: "https://github.com/alsa-project/alsa-lib/blob/master/COPYING",
      },
    ],
    installOnRequest: true,
    licenseNotice:
      "Flite itself uses a BSD-style license. It needs the audio library alsa-lib, which is LGPL-2.1-or-later. Checkstack does not ship it: it is downloaded unmodified from the Alpine package repository to your server when you install this entry, and used as a separate shared library.",
  },
  artifacts: [
    alsaLib,
    apk({
      id: "flite",
      repo: "main",
      file: "flite-2.2-r6",
      pkg: "flite",
      spdx: "BSD-4-Clause",
      x64: {
        sha256:
          "6dc9ba04457635e44e691a90e44e0541cf98ea3b7595e38b00957336ff615cd1",
        size: 13_747_668,
      },
      arm64: {
        sha256:
          "330664057997b7b6defc6a6abb243ac8ab1b8ffb7ecd23176b9f2e234cb10008",
        size: 13_678_041,
      },
    }),
  ],
  layout: {
    binary: "usr/bin/flite",
    libraryDirs: ["usr/lib", "lib"],
    envPaths: {},
  },
};
