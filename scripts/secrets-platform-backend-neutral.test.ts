import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: the secrets PLATFORM (its contract package and its settings UI)
 * knows no concrete backend. Each backend plugin contributes its id, label
 * and connection form through `secretBackendExtensionPoint`; the platform
 * renders what the registry serves. A backend's name in these packages means
 * someone special-cased it again (the Vault-only settings card this replaced).
 */
const ROOT = join(import.meta.dir, "..");
const PLATFORM_GLOBS = [
  "core/secrets-common/src/**/*.{ts,tsx}",
  "core/secrets-frontend/src/**/*.{ts,tsx}",
];
/** Backend plugins that exist today (extend when a new one ships). */
const BACKEND_NAMES = [/\bvault\b/i, /hashicorp/i];

describe("secrets platform is backend-neutral", () => {
  test("no concrete secrets backend is named in secrets-common or secrets-frontend", async () => {
    const hits: string[] = [];
    for (const pattern of PLATFORM_GLOBS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        const lines = (await Bun.file(join(ROOT, file)).text()).split("\n");
        for (const [index, line] of lines.entries()) {
          if (BACKEND_NAMES.some((name) => name.test(line))) {
            hits.push(`${file}:${index + 1}: ${line.trim()}`);
          }
        }
      }
    }
    expect(hits).toEqual([]);
  });
});
