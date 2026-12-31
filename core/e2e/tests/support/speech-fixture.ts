import { createServer, type Server } from "node:http";

/**
 * These three constants MUST equal `core/voice-backend/src/library/fixture-entries.ts`
 * (the e2e package cannot import a backend file); `scripts/speech-fixture-sync.test.ts`
 * fails when they drift.
 */
export const FIXTURE_ARCHIVE_BASE64 =
  "H4sIAAAAAAAAEystLtJPyszTT8usKCktStUtKSlmoDYwMDAwMDc1xSoOBkbmaOJmBqZGDAoGVHfJKEAHyorg6C/O4EpNzshXgCYDrtGAGgWjYBSMAobhDQDuDBA7AAgAAA==";
export const FIXTURE_PERMISSIVE_ID = "e2e-fixture-tts";
export const FIXTURE_GPL_ID = "e2e-fixture-gpl-tts";
export const FIXTURE_AIRGAP_ID = "e2e-fixture-airgap-tts";
export const FIXTURE_AIRGAP_BASE64 =
  "H4sIAAAAAAAA/+3SuwqDQBCFYWufQrEWd5E1z7MRL9uo7AXy+FlFCITYibH4v2aGac7ATHC2epqp6s3LB9uV3rvkbCJ6KLXV6LsKUTeffp1LqZRMMnH6Jj8E57WN8Vdk3VCRb+d3Y9q145xpYwe9lPs3pP/eDgAAAAAAAAAAAAAAAABw5A2t62R6ACgAAA==";
export const FIXTURE_AIRGAP_SIZE = 142;

/**
 * The artifact server of the speech library E2E: serves the tiny pinned
 * fixture archive the backend's test-only entries point at, so the install
 * flow runs end to end with no internet. Fixed port because the backend boots
 * once, before any spec, and is told the port through the environment
 * (`playwright.config.ts`). Node's `http`, not `Bun.serve` (specs run on Node).
 */
export const SPEECH_FIXTURE_PORT = 8789;

export interface SpeechFixtureServer {
  /** Requests received, newest last (the spec asserts the engine was fetched from here). */
  requests: string[];
  stop(): Promise<void>;
}

export async function startSpeechFixtureServer(): Promise<SpeechFixtureServer> {
  const bytes = Buffer.from(FIXTURE_ARCHIVE_BASE64, "base64");
  const requests: string[] = [];
  const server: Server = createServer((req, res) => {
    requests.push(req.url ?? "");
    res.writeHead(200, {
      "content-type": "application/gzip",
      "content-length": bytes.byteLength,
    });
    res.end(bytes);
  });
  await new Promise<void>((resolve) =>
    server.listen(SPEECH_FIXTURE_PORT, "127.0.0.1", resolve),
  );
  return {
    requests,
    stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
