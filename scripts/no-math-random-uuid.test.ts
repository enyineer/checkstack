import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { Glob } from "bun";

/**
 * Ids, tokens and nonces take their randomness from the CSPRNG
 * (`crypto.randomUUID` / `crypto.getRandomValues`), never `Math.random`.
 * `Math.random` stays fine for jitter, sampling or picking a quip. A manual e2e spec once polyfilled
 * `crypto.randomUUID` with `Math.random`, and CodeQL flagged every
 * `crypto.randomUUID()` call in the auth backend as insecure randomness.
 */
const ROOT = path.resolve(import.meta.dir, "..");

const ID_CONTEXT = /\b\w*(id|uuid|token|nonce|secret)\b\s*[:=]|randomUUID/i;

/** 1-based lines where `Math.random` feeds an id, token or uuid shim. */
export function findMathRandomIds({ source }: { source: string }): number[] {
  const lines = source.split("\n");
  const hits: number[] = [];
  lines.forEach((line, index) => {
    if (!/\bMath\.random\b/.test(line)) return;
    // The id is named on the same line, or the window shims randomUUID.
    const window = lines.slice(Math.max(0, index - 8), index + 1).join("\n");
    if (ID_CONTEXT.test(line) || /randomUUID/.test(window)) hits.push(index + 1);
  });
  return hits;
}

describe("ids and tokens never use Math.random", () => {
  it("detects the pattern", () => {
    expect(findMathRandomIds({ source: "c.randomUUID = () => String(Math.random())" })).toEqual([1]);
    expect(findMathRandomIds({ source: "const id = `x-${Math.random()}`;" })).toEqual([1]);
    expect(findMathRandomIds({ source: "const jitter = Math.random() * 10;" })).toEqual([]);
  });

  it("no source file mixes them", () => {
    const offenders = [
      ...new Glob("{core,plugins}/**/*.{ts,tsx}").scanSync({ cwd: ROOT }),
    ]
      .filter((file) => !/node_modules|\/dist\/|\.tsbuild/.test(file))
      .flatMap((file) =>
        findMathRandomIds({ source: readFileSync(path.join(ROOT, file), "utf8") }).map(
          (line) => `${file}:${line}`,
        ),
      );
    expect(offenders).toEqual([]);
  });
});
