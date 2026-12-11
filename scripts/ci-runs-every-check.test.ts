/**
 * Guard: every check script runs in CI and in `bun run check`.
 *
 * A `check:*` (or `*:check`) script that no workflow runs is a guard that
 * silently stops guarding: `check:migrations`, `check:input-bounds` and
 * `check:capabilities` once sat in `bun run check` only, while code comments
 * claimed CI enforced them. This test resolves every `bun run <script>` in
 * `.github/workflows/*.yml` and `.github/actions/**` (following package.json
 * scripts that call other scripts) and fails on a check no workflow reaches,
 * and on a check missing from the `check` group of `scripts/run-all.ts`.
 *
 * There is no exemption list. A script that is only a convenience subset of
 * `bun run test` is a `test:*` script, not a check.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { z } from "zod";

const ROOT = path.resolve(import.meta.dir, "..");

const packageJsonSchema = z.object({
  scripts: z.record(z.string(), z.string()),
});

const BUN_RUN = /\bbun run ([\w:.-]+)/g;

/** Script names a shell command line invokes through `bun run <name>`. */
export function scriptsInvokedBy({
  command,
  scripts,
}: {
  command: string;
  scripts: Readonly<Record<string, string>>;
}): string[] {
  return [...command.matchAll(BUN_RUN)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined && name in scripts);
}

/** Every script reachable from `roots`, following `bun run` inside script bodies. */
export function reachableScripts({
  roots,
  scripts,
}: {
  roots: readonly string[];
  scripts: Readonly<Record<string, string>>;
}): Set<string> {
  const seen = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const name = queue.pop();
    if (name === undefined || seen.has(name)) continue;
    seen.add(name);
    queue.push(...scriptsInvokedBy({ command: scripts[name] ?? "", scripts }));
  }
  return seen;
}

/** A script that guards something and must run in CI. */
export function isCheckScript(name: string): boolean {
  return name.startsWith("check:") || name.endsWith(":check");
}

/** The script names listed in the `check` group of `scripts/run-all.ts`. */
export function runAllCheckGroup({ source }: { source: string }): string[] {
  const block = /\bcheck:\s*\[([\s\S]*?)\]/.exec(source)?.[1] ?? "";
  return [...block.matchAll(/"([^"]+)"/g)]
    .map((match) => match[1]?.split(" ")[0])
    .filter((name): name is string => name !== undefined);
}

function readWorkflowText(): string {
  const parts: string[] = [];
  for (const pattern of [".github/workflows/*.yml", ".github/actions/**/*.yml"]) {
    for (const file of new Glob(pattern).scanSync({ cwd: ROOT, dot: true })) {
      parts.push(readFileSync(path.join(ROOT, file), "utf8"));
    }
  }
  return parts.join("\n");
}

describe("reachableScripts", () => {
  const scripts = {
    typecheck: "bun run typecheck:references:check && tsgo -b",
    "typecheck:references:check": "bun run scripts/x.ts --check",
    "check:a": "bun run scripts/a.ts",
    "check:b": "bun run scripts/b.ts",
  };

  it("follows scripts that call other scripts", () => {
    const reached = reachableScripts({
      roots: scriptsInvokedBy({ command: "run: bun run typecheck 2>&1", scripts }),
      scripts,
    });
    expect([...reached].toSorted()).toEqual(["typecheck", "typecheck:references:check"]);
  });

  it("ignores `bun run <file>` that is not a script name", () => {
    expect(scriptsInvokedBy({ command: "bun run scripts/a.ts", scripts })).toEqual([]);
  });

  it("classifies check scripts", () => {
    expect(isCheckScript("check:a")).toBe(true);
    expect(isCheckScript("generate:sdk:check")).toBe(true);
    expect(isCheckScript("generate:sdk")).toBe(false);
    expect(isCheckScript("test:forms")).toBe(false);
  });

  it("reads the run-all check group without flags", () => {
    expect(
      runAllCheckGroup({
        source: `const GROUPS = { generate: ["generate:sdk"], check: ["check:a", "check:b --x"] }`,
      }),
    ).toEqual(["check:a", "check:b"]);
  });
});

describe("every check script runs in CI", () => {
  const { scripts } = packageJsonSchema.parse(
    JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")),
  );
  const checks = Object.keys(scripts).filter((name) => isCheckScript(name));

  it("finds check scripts", () => {
    expect(checks.length).toBeGreaterThan(10);
  });

  it("every check script is reached from a workflow", () => {
    const reached = reachableScripts({
      roots: scriptsInvokedBy({ command: readWorkflowText(), scripts }),
      scripts,
    });
    expect(checks.filter((name) => !reached.has(name))).toEqual([]);
  });

  it("every check script is in the `bun run check` group", () => {
    const group = new Set(
      runAllCheckGroup({
        source: readFileSync(path.join(ROOT, "scripts", "run-all.ts"), "utf8"),
      }),
    );
    expect(checks.filter((name) => !group.has(name))).toEqual([]);
  });
});
