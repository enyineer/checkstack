/**
 * Guard: a one-time data upgrade that a plugin runs at start goes through
 * `runUpgradeStep`. With a bare try/catch, a database that stalled for ten
 * seconds during the upgrade left the work undone until somebody restarted.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.join(import.meta.dir, "..");

/** Why a start may fail instead of going on without the step. */
const STOPS_THE_START: Record<string, string> = {
  // What follows deletes the rules the conversion still has to read.
  runRoleModelConversion: "core/auth-backend/src/index.ts",
  runCoreMigrations: "core/backend/src/index.ts",
};

const UPGRADE_CALL =
  /(?<![\w.])(?:await |=> ?)?(?:[\w?]+\.)*((?:backfill|migrate|rekey|convert|importLegacy|ensureLegacy|rewriteReplaced|moveClear|encrypt)[A-Z]\w*|heal(?:[A-Z]\w*)?|run[A-Z]\w*(?:Migration|Migrations|Conversion))\(/g;

/** The calls in `source` that no `runUpgradeStep({ ... })` encloses. */
function unprotectedCalls({ source }: { source: string }): string[] {
  const code = source.replaceAll(/^\s*\/\/.*$/gm, "");
  const steps: [number, number][] = [];
  for (const { index } of code.matchAll(/runUpgradeStep\(/g)) {
    let depth = 0;
    let end = index + "runUpgradeStep".length;
    do {
      if (code[end] === "(") depth += 1;
      if (code[end] === ")") depth -= 1;
      end += 1;
    } while (depth > 0 && end < code.length);
    steps.push([index, end]);
  }
  return [...code.matchAll(UPGRADE_CALL)]
    .filter(({ index }) => !steps.some(([from, to]) => index > from && index < to))
    .map(([, name]) => name ?? "");
}

describe("one-time upgrades at start", () => {
  it("finds a call outside a step, and accepts one inside", () => {
    expect(unprotectedCalls({ source: "try { await backfillThings({ db }); } catch {}" })).toEqual(["backfillThings"]);
    expect(
      unprotectedCalls({ source: "await runUpgradeStep({ name, logger, run: () => store.backfillThings({ db }) });" }),
    ).toEqual([]);
  });

  it("are repeated when they fail", () => {
    const found: string[] = [];
    for (const file of new Glob("{core,plugins}/*/src/{index,plugin}.ts").scanSync({ cwd: ROOT })) {
      const source = readFileSync(path.join(ROOT, file), "utf8");
      // A method handed over as a value (`x: () => store.x()`) is run elsewhere.
      const handedOver = new Set([...source.matchAll(/(\w+): \(\) => \w+\.\1\(\)/g)].map(([, name]) => name));
      for (const name of unprotectedCalls({ source })) {
        if (STOPS_THE_START[name] !== file && !handedOver.has(name)) found.push(`${file}: ${name}`);
      }
    }
    expect(found).toEqual([]);
  });

  /**
   * Which data a plugin continues with is settled before its migrations. A
   * repeat in the background would let those run on the wrong tables, so this
   * step has its own retry, which holds the plugin back.
   */
  it("settle a plugin's data only where a failure holds the plugin back", () => {
    const callers: string[] = [];
    for (const file of new Glob("core/backend/src/**/*.ts").scanSync({ cwd: ROOT })) {
      if (/\.test\.ts$/.test(file)) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8").replaceAll(/^\s*(\*|\/\/).*$/gm, "");
      for (const [, name] of source.matchAll(
        /(?<!function )\b(settlePluginData|displaceForeignData|reclaimDisplacedData|adoptPreviousPluginData)\(/g,
      )) {
        callers.push(`${file}: ${name}`);
      }
    }
    expect(callers.toSorted()).toEqual([
      "core/backend/src/plugin-manager/plugin-phases.ts: settlePluginData",
      "core/backend/src/utils/settle-plugin-data.ts: adoptPreviousPluginData",
      "core/backend/src/utils/settle-plugin-data.ts: displaceForeignData",
      "core/backend/src/utils/settle-plugin-data.ts: reclaimDisplacedData",
    ]);
    const phases = readFileSync(path.join(ROOT, "core/backend/src/plugin-manager/plugin-phases.ts"), "utf8");
    const guarded = [...phases.matchAll(/guard\(\(\) =>\s*(?:settle\(|withPluginLock\()/g)];
    expect(guarded).toHaveLength([...phases.matchAll(/\bsettle\(\{|\bsettle\(args\)/g)].length);
  });
});
