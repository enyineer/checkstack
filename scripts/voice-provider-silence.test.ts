/**
 * Every voice provider on which Checkstack speaks proves that a callee is not
 * met with silence: its package has a test that runs `assertSpeaksAfterPickup`
 * from `@checkstack/voice-backend-api/testing`.
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");

async function filesMatching({
  pattern,
  cwd,
  content,
}: {
  pattern: string;
  cwd: string;
  content: RegExp;
}): Promise<string[]> {
  const found: string[] = [];
  for await (const file of new Glob(pattern).scan({ cwd })) {
    if (file.includes("node_modules")) continue;
    if (content.test(await Bun.file(resolve(cwd, file)).text()))
      found.push(file);
  }
  return found;
}

describe("voice providers with platform speech", () => {
  it("are all covered by the pickup silence test", async () => {
    const sources = await filesMatching({
      pattern: "{core,plugins}/*/src/**/*.ts",
      cwd: root,
      content: /usesPlatformSpeech:\s*true/,
    });
    const providers = new Set(
      sources
        // The generated docs index quotes the docs.
      .filter((file) => !/\.(test|d)\.ts$|\/generated\//.test(file))
        .map((file) => file.split("/").slice(0, 2).join("/")),
    );
    // The scan itself must find the provider that exists.
    expect([...providers]).toContain("plugins/voice-sip-backend");
    const uncovered: string[] = [];
    for (const provider of providers) {
      const tests = await filesMatching({
        pattern: "src/**/*.test.ts",
        cwd: resolve(root, provider),
        content: /assertSpeaksAfterPickup\(/,
      });
      if (tests.length === 0) uncovered.push(provider);
    }
    expect(uncovered).toEqual([]);
  });
});
