import { describe, expect, it } from "bun:test";
import { execSync } from "node:child_process";

/**
 * GitHub push protection rejects a push whose commits contain strings that look
 * like real provider credentials, even fake ones in tests. A rejected push means
 * rewriting unpushed history, so catch the shapes here first. Build test values
 * that must look like a key at runtime by concatenation, or use an obvious
 * placeholder such as `sk_example_NOT_A_REAL_KEY_...`.
 */
// Only shapes GitHub blocks WITHOUT a checksum or allow-list: documented example
// keys (AKIAIOSFODNN7EXAMPLE), checksum-invalid GitHub tokens and the IT-only key
// files under test-fixtures/ push fine and are deliberately not matched.
const PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: "Stripe live key", re: /\b[sr]k_live_[0-9A-Za-z]{20,}/ },
];

export function findPushProtectedSecrets({ text }: { text: string }): string[] {
  return PATTERNS.filter(({ re }) => re.test(text)).map(({ name }) => name);
}

describe("no push-protected secret shapes in the tree", () => {
  it("detects the shapes it guards against", () => {
    expect(findPushProtectedSecrets({ text: `"sk_${"live"}_${"4eC39HqLyjWDarjtT1zdp7dc"}"` })).toEqual([
      "Stripe live key",
    ]);
    expect(findPushProtectedSecrets({ text: "sk_example_NOT_A_REAL_KEY_000000" })).toEqual([]);
  });

  it("no tracked file contains one", () => {
    const files = execSync("git ls-files -z", { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      .split("\0")
      .filter((f) => f && !/\.(png|jpe?g|gif|webp|woff2?|ttf|ico|pdf|lockb|wasm|onnx|mp3|mp4|zip|gz)$/i.test(f));
    const hits: string[] = [];
    for (const f of files) {
      let text: string;
      try {
        text = require("node:fs").readFileSync(f, "utf8");
      } catch {
        continue;
      }
      for (const name of findPushProtectedSecrets({ text })) hits.push(`${f}: ${name}`);
    }
    expect(hits).toEqual([]);
  });
});
