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
export declare const FIXTURE_ARCHIVE_BASE64 =
  "H4sIAAAAAAAAEystLtJPyszTT8usKCktStUtKSlmoDYwMDAwMDc1xSoOBkbmaOJmBqZGDAoGVHfJKEAHyorg6C/O4EpNzshXgCYDrtGAGgWjYBSMAobhDQDuDBA7AAgAAA==";
export declare const FIXTURE_ARCHIVE_SHA256 =
  "29cee065241ba47d0b225d2dd785776316a2e899a96a37c9da6e74c226bfba71";
export declare const FIXTURE_ARCHIVE_SIZE = 97;
export declare const FIXTURE_PERMISSIVE_ID = "e2e-fixture-tts";
export declare const FIXTURE_GPL_ID = "e2e-fixture-gpl-tts";
export declare function fixtureEntries({
  env,
}?: {
  env?: NodeJS.ProcessEnv;
}): SpeechLibraryEntry[];
