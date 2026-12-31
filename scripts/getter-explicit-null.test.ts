import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: a single-record getter that can find nothing answers with an explicit
 * `null`, never with an empty body.
 *
 * `healthcheck.getConfiguration` was declared `.output(Schema.optional())` and
 * returned `undefined` for a missing (or unreadable) check, which goes over the
 * wire as an empty response. Clients (the Backstage scaffolder, the SDK, curl)
 * cannot tell that from a failed or truncated call, while `catalog.getSystem`
 * correctly answered `null`. A getter's output must be `.nullable()`.
 *
 * The scan reads every `rpc-contract.ts`, finds procs named `get*` / `find*`
 * and fails when the `.output(...)` expression ends in `.optional()` or is
 * `z.void()` / `z.undefined()`.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = ["core/*-common/src/rpc-contract.ts", "plugins/*-common/src/rpc-contract.ts"];

/** Contents of the balanced parentheses that start at `open` (index of "("). */
function balanced({ source, open }: { source: string; open: number }): string {
  let depth = 0;
  for (let index = open; index < source.length; index++) {
    const char = source[index];
    if (char === "(") depth++;
    else if (char === ")") {
      depth--;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  return "";
}

/** `procName -> output expression` for every proc declared in the contract. */
export function readProcOutputs({ source }: { source: string }): Array<{ name: string; output: string }> {
  const results: Array<{ name: string; output: string }> = [];
  const procs = [...source.matchAll(/\n {2}(\w+): proc\(/g)];
  procs.forEach((match, index) => {
    const start = match.index! + match[0].length;
    const end = procs[index + 1]?.index ?? source.length;
    const block = source.slice(start, end);
    const marker = block.indexOf(".output(");
    if (marker === -1) return;
    results.push({
      name: match[1]!,
      output: balanced({ source: block, open: marker + ".output".length }).trim(),
    });
  });
  return results;
}

const EMPTY_BODY = /\.optional\(\)$|^z\.(?:void|undefined)\(\)$/;

export function findEmptyBodyGetters({ source }: { source: string }): string[] {
  return readProcOutputs({ source })
    .filter(({ name }) => /^(?:get|find)[A-Z]/.test(name))
    .filter(({ output }) => EMPTY_BODY.test(output))
    .map(({ name }) => name);
}

describe("single-record getters answer null, not an empty body", () => {
  test("no get*/find* procedure declares an optional or void output", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        const source = readFileSync(join(ROOT, file), "utf8");
        for (const name of findEmptyBodyGetters({ source })) offenders.push(`${file}: ${name}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the guard catches the original healthcheck.getConfiguration declaration", () => {
    const original = [
      "  getConfiguration: proc({",
      "    userType: \"authenticated\",",
      "  })",
      "    .input(z.object({ id: ResourceIdSchema }))",
      "    .output(HealthCheckConfigurationSchema.optional()),",
      "",
      "  getSystem: proc({",
      "    userType: \"authenticated\",",
      "  })",
      "    .output(SystemSchema.nullable()),",
    ].join("\n");
    expect(findEmptyBodyGetters({ source: `\n${original}` })).toEqual(["getConfiguration"]);
  });
});
