import type { SpeechLibraryEntry } from "@checkstack/voice-backend-api";

/**
 * TEST-ONLY library entries for the Playwright E2E, so CI needs no internet:
 * a tiny pinned archive is served by the spec's fixture server. They are
 * registered ONLY outside production and only when
 * `CHECKSTACK_SPEECH_FIXTURE_PORT` is set (never in a real deployment).
 *
 * The archive is a constant (a gzip tar holding `usr/bin/fixture-tts`), so the
 * backend and the Playwright process agree on its SHA-256 without sharing a
 * gzip implementation.
 */
export const FIXTURE_ARCHIVE_BASE64 =
  "H4sIAAAAAAAAEystLtJPyszTT8usKCktStUtKSlmoDYwMDAwMDc1xSoOBkbmaOJmBqZGDAoGVHfJKEAHyorg6C/O4EpNzshXgCYDrtGAGgWjYBSMAobhDQDuDBA7AAgAAA==";
export const FIXTURE_ARCHIVE_SHA256 =
  "29cee065241ba47d0b225d2dd785776316a2e899a96a37c9da6e74c226bfba71";
export const FIXTURE_ARCHIVE_SIZE = 97;
export const FIXTURE_PERMISSIVE_ID = "e2e-fixture-tts";
export const FIXTURE_GPL_ID = "e2e-fixture-gpl-tts";
/**
 * An entry whose pinned URL can NEVER be reached (an unused local port): the
 * only way to install it is to upload its file, the air-gapped flow. The bytes
 * are `FIXTURE_AIRGAP_BASE64`.
 */
export const FIXTURE_AIRGAP_ID = "e2e-fixture-airgap-tts";
export const FIXTURE_AIRGAP_BASE64 =
  "H4sIAAAAAAAA/+3SuwqDQBCFYWufQrEWd5E1z7MRL9uo7AXy+FlFCITYibH4v2aGac7ATHC2epqp6s3LB9uV3rvkbCJ6KLXV6LsKUTeffp1LqZRMMnH6Jj8E57WN8Vdk3VCRb+d3Y9q145xpYwe9lPs3pP/eDgAAAAAAAAAAAAAAAABw5A2t62R6ACgAAA==";
export const FIXTURE_AIRGAP_SHA256 =
  "2a9eb92ce34a3bb60db42abf35959c4ff841e232180685ac68c9ecdac7bea611";
export const FIXTURE_AIRGAP_SIZE = 142;

function fixtureEntry({
  id,
  label,
  port,
  spdx,
  notice,
  unreachable = false,
  recommended = false,
  voices,
}: {
  id: string;
  label: string;
  port: number;
  spdx: string;
  notice?: string;
  unreachable?: boolean;
  recommended?: boolean;
  voices?: SpeechLibraryEntry["voices"];
}): SpeechLibraryEntry {
  const source = unreachable
    ? {
        url: `http://127.0.0.1:9/${id}.tar.gz`,
        sha256: FIXTURE_AIRGAP_SHA256,
        size: FIXTURE_AIRGAP_SIZE,
      }
    : {
        url: `http://127.0.0.1:${port}/${id}.tar.gz`,
        sha256: FIXTURE_ARCHIVE_SHA256,
        size: FIXTURE_ARCHIVE_SIZE,
      };
  return {
    meta: {
      id,
      label,
      kind: "tts",
      setup: "install",
      summary: "A tiny fixture engine for the end-to-end tests.",
      requirements: {
        cpuCores: 1,
        ramMb: 16,
        diskMb: 1,
        gpu: "none",
        arches: ["x64", "arm64"],
      },
      latency: "Instant",
      languages: { kind: "tags", tags: ["en"] },
      cost: "Free",
      quality: "Test voice",
      privacy: "Audio stays on your servers.",
      pros: ["Tiny"],
      cons: ["Not a real engine"],
      licenses: [{ spdx, scope: "fixture" }],
      ...(recommended ? { recommendedRank: 1000 } : {}),
      installOnRequest: true,
      ...(notice ? { licenseNotice: notice } : {}),
    },
    ...(voices ? { voices } : {}),
    artifacts: [
      {
        id: "engine",
        kind: "tar.gz",
        license: { spdx },
        sources: { "linux-x64": source, "linux-arm64": source },
      },
    ],
    layout: {
      binary: "usr/bin/fixture-tts",
      libraryDirs: ["usr/lib"],
      envPaths: {},
    },
  };
}

export function fixtureEntries({
  env = process.env,
}: { env?: NodeJS.ProcessEnv } = {}): SpeechLibraryEntry[] {
  const port = Number(env.CHECKSTACK_SPEECH_FIXTURE_PORT);
  if (env.NODE_ENV === "production" || !Number.isInteger(port) || port <= 0)
    return [];
  return [
    fixtureEntry({
      id: FIXTURE_PERMISSIVE_ID,
      label: "Fixture TTS (permissive)",
      port,
      spdx: "MIT",
      recommended: true,
      voices: [
        { id: "low", label: "Low (fixture)", description: "A 220 Hz tone." },
        { id: "high", label: "High (fixture)", description: "A 440 Hz tone." },
      ],
    }),
    fixtureEntry({
      id: FIXTURE_AIRGAP_ID,
      label: "Fixture TTS (air-gapped)",
      port,
      spdx: "MIT",
      unreachable: true,
    }),
    fixtureEntry({
      id: FIXTURE_GPL_ID,
      label: "Fixture TTS (GPL)",
      port,
      spdx: "GPL-3.0-or-later",
      notice: "Fixture GPL-3.0 notice: this stands in for a copyleft engine.",
    }),
  ];
}
