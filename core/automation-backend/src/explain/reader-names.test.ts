import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { explainWithNames } from "./reader-names";

describe("explainWithNames", () => {
  it("reads each name once and writes it into the text", async () => {
    const asked: string[][] = [];
    const text = await explainWithNames({
      loadNames: async ({ ids }) => {
        asked.push(ids);
        return new Map([["s1", "Orders API"]]);
      },
      explain: (name) =>
        `${name({ kind: "system", id: "s1" })}, ${name({ kind: "system", id: "s1" })}, ${name({ kind: "system", id: "s2" })}`,
    });
    expect(text).toBe("Orders API, Orders API, a system you cannot see");
    expect(asked).toEqual([["s1", "s2"]]);
  });

  it("never shows an id when the names cannot be read", async () => {
    const text = await explainWithNames({
      loadNames: async () => {
        throw new Error("catalog is down");
      },
      explain: (name) => name({ kind: "environment", id: "env-uuid" }),
    });
    expect(text).toBe("an environment you cannot see");
  });
});

describe("the words of an explanation", () => {
  /** Words of the engine. A reader knows systems, runs, steps and conditions. */
  const FORBIDDEN =
    /\b(edges?|behaviou?rs?|members?|holds?|UTC|UUID|payloads?|instances?|dispatch|run-as|artifacts?|entity|latch(ed)?|concurrency|templates?)\b|\{\{|\bid\b/i;
  const FILES = [
    "explain-run.ts",
    "explain-condition.ts",
    "explain-filter.ts",
    "check-event.ts",
    "outcome-explain.ts",
    "fix-hints.ts",
    "../run-problem.ts",
  ];

  it("uses no word of the engine", () => {
    const wrong = FILES.flatMap((file) => {
      const source = readFileSync(join(import.meta.dir, file), "utf8")
        .replaceAll(/\/\*[\s\S]*?\*\//g, "")
        .replaceAll(/^\s*\/\/.*$/gm, "")
        .replaceAll(/^\s*(pattern:|import ).*$/gm, "");
      return [...source.matchAll(/"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)]
        .map((match) => (match[1] ?? match[2] ?? "").replaceAll(/\$\{[^}]*\}/g, "x"))
        .filter((text) => text.trim().includes(" ") && !/\b(SELECT|FROM|AND)\b/.test(text))
        .filter((text) => FORBIDDEN.test(text))
        .map((text) => `${file}: ${text}`);
    });
    expect(wrong).toEqual([]);
  });
});
