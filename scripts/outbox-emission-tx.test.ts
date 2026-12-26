import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Guard: an outbox hook (`defineHook({ outbox: true })`) is only atomic with
 * its write when the emit passes the write's transaction. So in non-test
 * source every `emitResourceLifecycle(...)` call and every emit of an outbox
 * hook (`emitHook({ hook: X, ... })` / `eventBus.emit({ hook: X, ... })`) must
 * pass `tx`. A call that genuinely cannot share a transaction is listed in
 * {@link ACCEPTED} with its reason.
 */
const ROOT = path.join(import.meta.dir, "..");

/** `<file>` -> why its emit has no transaction to join. */
const ACCEPTED: Record<string, string> = {
  "core/embed-backend/src/widget-lifecycle.ts":
    "Widgets are code-registered definitions: created/deleted follow plugin registration/uninstall (no DB write at all) and updated follows a settings write the platform performs inside registerSettings onChange, which hands the callback no transaction.",
  "core/backend-api/src/resource-lifecycle.ts":
    "The helper itself: it forwards the caller's `tx` (passed through, optional by design).",
};

function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", ".tsbuild", "dist", "generated", ".dev"].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (
        /\.tsx?$/.test(entry.name) &&
        !/\.(test|it\.test)\.tsx?$/.test(entry.name) &&
        !/test-(utils|fakes|fixtures)/.test(entry.name)
      ) {
        out.push(full);
      }
    }
  };
  for (const parent of ["core", "plugins"]) {
    const abs = path.join(ROOT, parent);
    for (const pkg of fs.readdirSync(abs, { withFileTypes: true })) {
      const src = path.join(abs, pkg.name, "src");
      if (pkg.isDirectory() && fs.existsSync(src)) walk(src);
    }
  }
  return out;
}

/** The text of each balanced `name( ... )` call in `source`. */
export function callsOf({ source, name }: { source: string; name: string }): string[] {
  const calls: string[] = [];
  let from = 0;
  for (;;) {
    const at = source.indexOf(`${name}(`, from);
    if (at === -1) break;
    let depth = 0;
    let end = at + name.length;
    for (; end < source.length; end++) {
      if (source[end] === "(") depth++;
      else if (source[end] === ")" && --depth === 0) break;
    }
    calls.push(source.slice(at, end + 1));
    from = end + 1;
  }
  return calls;
}

/** Property / const names of every hook declared with `outbox: true`. */
export function outboxHookNames({ sources }: { sources: string[] }): Set<string> {
  const names = new Set<string>();
  for (const source of sources) {
    for (const block of callsOf({ source, name: "defineHook" })) {
      if (!/\boutbox:\s*true\b/.test(block)) continue;
      const before = source.slice(0, source.indexOf(block));
      const m = /(\w+)\s*[:=]\s*$/.exec(before.trimEnd());
      if (m) names.add(m[1]!);
    }
  }
  return names;
}

const TX = /\btx\b/;

describe("outbox emissions pass tx", () => {
  const files = sourceFiles().map((file) => ({
    rel: path.relative(ROOT, file),
    // Comments (JSDoc examples) are not calls.
    source: fs
      .readFileSync(file, "utf8")
      .replaceAll(/\/\*[\s\S]*?\*\//g, "")
      .replaceAll(/^\s*\/\/.*$/gm, ""),
  }));
  const hookNames = outboxHookNames({ sources: files.map((f) => f.source) });

  it("finds the outbox hooks", () => {
    for (const name of ["resourceCreated", "windowStarted", "detected", "created"]) {
      expect(hookNames.has(name)).toBe(true);
    }
  });

  it("every emitResourceLifecycle call and outbox-hook emit passes tx", () => {
    const hookRef = new RegExp(`hook:\\s*[\\w.]*\\b(${[...hookNames].join("|")})\\b`);
    const missing: string[] = [];
    for (const { rel, source } of files) {
      if (rel in ACCEPTED) continue;
      for (const name of ["emitResourceLifecycle", "emitHook", "emit"]) {
        for (const call of callsOf({ source, name })) {
          const isLifecycle = name === "emitResourceLifecycle";
          if (!isLifecycle && !hookRef.test(call)) continue;
          if (name === "emit" && !/\bhook:/.test(call)) continue;
          if (!TX.test(call)) missing.push(`${rel}: ${call.replace(/\s+/g, " ").slice(0, 110)}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("every accepted exception still exists and has a reason", () => {
    for (const [file, reason] of Object.entries(ACCEPTED)) {
      expect({ file, exists: fs.existsSync(path.join(ROOT, file)) }).toEqual({ file, exists: true });
      expect(reason.length).toBeGreaterThan(20);
    }
  });
});
