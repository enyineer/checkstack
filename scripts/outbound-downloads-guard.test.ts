/**
 * Guard: no backend downloads an artifact with its own HTTP call. Downloads go
 * through the outbound network service (mirror rules, proxy, trusted
 * certificates, retries, resume, SHA-256 verification); see
 * `outbound-downloads.logic.ts` for the exact signature.
 *
 * `ALLOWED` lists files that match the signature for a legitimate reason
 * (each states why it cannot use the service). `PENDING` lists files that must
 * move onto the service and what the change is: the list may only shrink. A
 * stale entry (a file that no longer matches) fails, so the lists cannot rot.
 *
 * Run: `bun run test scripts/outbound-downloads-guard.test.ts`
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import { findRawArtifactDownloads } from "./outbound-downloads.logic";

const SCAN_GLOBS = ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"];

/** file -> why a download here legitimately does not use the service. */
const ALLOWED: Record<string, string> = {
  "core/backend/src/services/plugin-installers/github-installer.ts":
    "Host-level plugin installer (core/backend cannot depend on a platform plugin). Uses createExternalFetch, so the configured proxy and trusted certificates apply; the plugin is chosen by the admin and has no pinned checksum.",
  "core/backend/src/services/plugin-installers/npm-installer.ts":
    "Host-level plugin installer. Uses createExternalFetch (proxy and trusted certificates apply); the tarball is verified against the registry's dist integrity (integrity.ts).",
  "core/script-packages-backend/src/testing/stub-registry.ts":
    "Test fixture: a registry served on this machine, never part of a running server.",
  "core/notification-backend/src/identity-login.ts":
    "A sign-in redirect client; the match is a `.zip` string, not a download.",
  "plugins/auth-saml-backend/src/helpers.ts":
    "Fetches and parses small SAML metadata XML (bounded), not an artifact.",
};

/**
 * file -> the change that moves it onto the service. Delete the entry in the
 * same commit that makes it.
 */
const PENDING: Record<string, string> = {};

async function scan(): Promise<Array<{ file: string; source: string }>> {
  const files: Array<{ file: string; source: string }> = [];
  for (const pattern of SCAN_GLOBS) {
    for await (const file of new Glob(pattern).scan(".")) {
      if (/\.(test|it\.test|stories)\.tsx?$|\/generated\/|\.d\.ts$/.test(file))
        continue;
      if (/(^|\/)(frontend|[a-z-]+-frontend|ui|e2e|scripts)\//.test(file))
        continue;
      files.push({ file, source: readFileSync(file, "utf8") });
    }
  }
  return files;
}

describe("no backend downloads an artifact outside the outbound network service", () => {
  test("every raw download is allowed with a reason or pending a migration", async () => {
    const found = findRawArtifactDownloads({ files: await scan() });
    const known = new Set([...Object.keys(ALLOWED), ...Object.keys(PENDING)]);
    const unreviewed = found.filter(
      (file) =>
        known.has(file) === false &&
        // The service itself and its transport are the one place that downloads.
        !file.startsWith("core/outbound-proxy-backend/src/") &&
        file !== "core/backend-api/src/pinned-http-transport.ts",
    );
    expect(unreviewed).toEqual([]);
  });

  test("the allow-lists have no stale entries", async () => {
    const found = new Set(findRawArtifactDownloads({ files: await scan() }));
    const stale = [...Object.keys(ALLOWED), ...Object.keys(PENDING)].filter(
      (file) => !found.has(file),
    );
    expect(stale).toEqual([]);
  });

  test("the speech downloads go through fetchVerified (no pending entries are left)", async () => {
    expect(Object.keys(PENDING)).toEqual([]);
    expect(findRawArtifactDownloads({ files: await scan() })).not.toContain(
      "core/voice-backend/src/speech-model.ts",
    );
    // The model download lives in the library's reconciler now (one mechanism), on the same service.
    expect(
      readFileSync("core/voice-backend/src/library/reconciler.ts", "utf8"),
    ).toContain("fetchVerified");
  });
});
