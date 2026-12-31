/**
 * Guard: the speech library E2E fixture constants in the e2e package must equal
 * the backend's test-only entries (the e2e package cannot import backend code).
 * If they drift, the Playwright install flow fails with a checksum mismatch for
 * a reason that is hard to see.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dir, "..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const constant = ({ source, name }: { source: string; name: string }) =>
  new RegExp(`export const ${name}\\s*=\\s*"([^"]+)"`).exec(source)?.[1];

describe("speech fixture constants", () => {
  const backend = read("core/voice-backend/src/library/fixture-entries.ts");
  const e2e = read("core/e2e/tests/support/speech-fixture.ts");
  it.each([
    "FIXTURE_ARCHIVE_BASE64",
    "FIXTURE_PERMISSIVE_ID",
    "FIXTURE_GPL_ID",
    "FIXTURE_AIRGAP_BASE64",
    "FIXTURE_AIRGAP_ID",
  ])("%s is identical in both places", (name) => {
    const fromBackend = constant({ source: backend, name });
    expect(fromBackend).toBeTruthy();
    expect(constant({ source: e2e, name })).toBe(fromBackend);
  });
  it("the backend registers the fixtures only outside production", () => {
    expect(backend).toContain('env.NODE_ENV === "production"');
  });
});
