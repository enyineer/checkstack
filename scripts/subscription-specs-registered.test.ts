import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import path from "node:path";

/**
 * Every notification subscription a `*-common` package defines must be
 * registered by some backend on `notificationSubscriptionExtensionPoint`.
 * `notifyForSubscription` rejects an unregistered spec, so a missing
 * registration silently drops every notification for it (satellite
 * connectivity shipped that way). This is a static guard: it reads source.
 */
const repoRoot = path.resolve(import.meta.dir, "..");

async function readSources({ pattern }: { pattern: string }) {
  const files: Array<{ file: string; text: string }> = [];
  for await (const file of new Glob(pattern).scan({ cwd: repoRoot })) {
    if (file.includes(".test.")) continue;
    files.push({ file, text: await Bun.file(path.join(repoRoot, file)).text() });
  }
  return files;
}

describe("notification subscription specs", () => {
  test("every defined subscription is registered by a backend", async () => {
    const commons = [
      ...(await readSources({ pattern: "core/*-common/src/**/*.ts" })),
      ...(await readSources({ pattern: "plugins/*-common/src/**/*.ts" })),
    ];
    const backends = [
      ...(await readSources({ pattern: "core/*-backend/src/**/*.ts" })),
      ...(await readSources({ pattern: "plugins/*-backend/src/**/*.ts" })),
    ];
    const defined = commons.flatMap(({ file, text }) =>
      [...text.matchAll(/export const (\w+)\s*=\s*defineSubscription\(/g)].map(
        (match) => ({ file, name: match[1] ?? "" }),
      ),
    );
    expect(defined.length).toBeGreaterThan(0);
    const backendText = backends.map(({ text }) => text).join("\n");
    const unregistered = defined.filter(
      ({ name }) => !new RegExp(String.raw`\.register\(\s*${name}\s*\)`).test(backendText),
    );
    expect(unregistered).toEqual([]);
  });
});
