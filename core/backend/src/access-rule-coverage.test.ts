import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Repo-wide access-rule consistency guard.
 *
 * Access rules only reach the role editor, the capabilities and the
 * boot-time orphan sweep if they are REGISTERED (backend plugin
 * `registerResource` / `registerAccessRules` / host `registerCoreAccessRules`).
 * A rule that is defined and exported but never registered fails silently: the
 * rule shows up for nobody, is not grantable, and hand-inserted DB rows are
 * deleted on the next boot. This exact gap shipped for `api-docs.read`.
 *
 * These tests fail when:
 * 1. an exported `defineResource(...)` has no `registerResource(<it>)`,
 * 2. an exported `defineAccessRule(...)` rule is used by NO contract
 *    procedure (a router registers the rules its contract uses) and is never
 *    passed to `registerAccessRules`, or a record of plain rules is never
 *    flattened into it (`flattenAccessRules(<record>)`), or
 * 3. two distinct rules share one qualified id, which collapses them into one
 *    grantable rule.
 */

const REPO_ROOT = path.resolve(import.meta.dir, "../../..");

/** Directories scanned for access.ts definitions and registering consumers. */
const SCOPE_DIRS = ["core", "plugins"];
/** Plugin scaffolds are templates, not registered code. */
const EXCLUDED_DIR_NAMES = new Set([
  "_test-scaffolds",
  "node_modules",
  "generated",
  "drizzle",
  ".tsbuild",
]);

function walkSrcFiles(rootDir: string): string[] {
  const out: string[] = [];
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      if (EXCLUDED_DIR_NAMES.has(entry)) continue;
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) {
        visit(full);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(entry)) continue;
      // Tests and type declarations never register rules.
      if (/\.(test|it\.test|d)\.tsx?$/.test(entry)) continue;
      out.push(full);
    }
  };
  visit(rootDir);
  return out;
}

function repoScopeDirs(): string[] {
  return SCOPE_DIRS.map((d) => path.join(REPO_ROOT, d)).filter((d) =>
    existsSync(d),
  );
}

/** All package-level access.ts definition files (each at PKG/src/access.ts). */
function findAccessDefinitionFiles(): string[] {
  return repoScopeDirs().flatMap((scopeDir) =>
    readdirSync(scopeDir)
      .map((pkg) => path.join(scopeDir, pkg, "src", "access.ts"))
      .filter((f) => existsSync(f)),
  );
}

/** Package root (e.g. `<repo>/core/api-docs-common`) of a src file. */
function packageRootOf(file: string): string {
  return path.dirname(path.dirname(file));
}

const EXPORT_CONST_RE = /export const (\w+)\s*=\s*(defineResource|defineAccessRule)\(/g;
const EXPORT_RECORD_RE = /export const (\w+Access)\s*=\s*\{/g;

const allSrcFiles = repoScopeDirs().flatMap((d) => walkSrcFiles(d));
const accessDefFiles = findAccessDefinitionFiles();
const contentsByFile = new Map<string, string>(
  allSrcFiles.map((f) => [f, readFileSync(f, "utf8")]),
);

/** Source of every file outside `pkgRoot` (the registering backends). */
function consumersOutside(pkgRoot: string): string[] {
  return allSrcFiles
    .filter((file) => !file.startsWith(pkgRoot + path.sep))
    .map((file) => contentsByFile.get(file) ?? "");
}

/** The body of `export const <name> = { ... };` (balanced braces). */
function recordBody({ content, name }: { content: string; name: string }): string {
  const start = content.indexOf(`export const ${name}`);
  const open = content.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < content.length; index++) {
    if (content[index] === "{") depth++;
    if (content[index] === "}" && --depth === 0) return content.slice(open, index);
  }
  return "";
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** Qualified ids of every rule some contract procedure carries. */
async function contractUsedRuleIds(): Promise<Set<string>> {
  const used = new Set<string>();
  for (const pattern of ["core/*-common/src/rpc-contract.ts", "plugins/*-common/src/rpc-contract.ts"]) {
    for await (const file of new Glob(pattern).scan({ cwd: REPO_ROOT })) {
      const mod = (await import(path.resolve(REPO_ROOT, file))) as Record<string, unknown>;
      for (const exported of Object.values(mod)) {
        if (!isObject(exported)) continue;
        for (const proc of Object.values(exported)) {
          const meta = isObject(proc) && isObject(proc["~orpc"]) ? proc["~orpc"].meta : undefined;
          const access = isObject(meta) ? meta.access : undefined;
          if (!Array.isArray(access)) continue;
          for (const rule of access) {
            if (isObject(rule) && typeof rule.qualifiedId === "string") used.add(rule.qualifiedId);
          }
        }
      }
    }
  }
  return used;
}

/** Every rule qualified id inside an exported value (a rule or a record of rules). */
function ruleIdsOf(value: unknown): string[] {
  if (!isObject(value)) return [];
  if (typeof value.qualifiedId === "string" && typeof value.level === "string") {
    return [value.qualifiedId];
  }
  return Object.values(value).flatMap((child) => ruleIdsOf(child));
}

describe("access rule definitions", () => {
  it("discovers the repo's access.ts files (layout guard)", () => {
    expect(accessDefFiles.length).toBeGreaterThanOrEqual(25);
  });

  it("every exported resource is registered with env.registerResource", () => {
    const unregistered: string[] = [];
    for (const defFile of accessDefFiles) {
      const content = contentsByFile.get(defFile) ?? "";
      const consumers = consumersOutside(packageRootOf(defFile));
      for (const match of content.matchAll(EXPORT_CONST_RE)) {
        if (match[2] !== "defineResource") continue;
        const name = match[1];
        const registered = consumers.some((source) =>
          new RegExp(`registerResource\\(\\s*(?:\\{\\s*resource:\\s*)?${name}\\b`).test(source),
        );
        if (!registered) unregistered.push(`${path.relative(REPO_ROOT, defFile)}: ${name}`);
      }
    }
    expect(unregistered).toEqual([]);
  });

  it("every exported standalone rule or plain rule record is registered", async () => {
    const used = await contractUsedRuleIds();
    // A rule a contract procedure carries is registered by `rpc.registerRouter`.
    const usedByContract = async ({ file, name }: { file: string; name: string }) => {
      const mod = (await import(file)) as Record<string, unknown>;
      const ids = ruleIdsOf(mod[name]);
      return ids.length > 0 && ids.every((id) => used.has(id));
    };
    const unregistered: string[] = [];
    for (const defFile of accessDefFiles) {
      const content = contentsByFile.get(defFile) ?? "";
      const consumers = consumersOutside(packageRootOf(defFile));
      const registers = (name: string, pattern: (name: string) => RegExp): boolean =>
        consumers.some((source) => pattern(name).test(source));
      for (const match of content.matchAll(EXPORT_CONST_RE)) {
        if (match[2] !== "defineAccessRule") continue;
        const name = match[1];
        // Registered directly, or through a record that is flattened.
        const direct = registers(
          name,
          (n) => new RegExp(`registerAccessRules\\([^)]*\\b${n}\\b`),
        );
        if (!direct) {
          // Allowed when a `*Access` record of this file that contains it is flattened.
          const records = [...content.matchAll(EXPORT_RECORD_RE)].map((m) => m[1]);
          const viaRecord = records.some(
            (record) =>
              recordBody({ content, name: record }).includes(name) &&
              registers(record, (n) => new RegExp(`flattenAccessRules\\(\\s*${n}\\s*\\)`)),
          );
          if (!viaRecord && !(await usedByContract({ file: defFile, name }))) {
            unregistered.push(`${path.relative(REPO_ROOT, defFile)}: ${name}`);
          }
        }
      }
      for (const match of content.matchAll(EXPORT_RECORD_RE)) {
        const name = match[1];
        if (!recordBody({ content, name }).includes("defineAccessRule(")) continue;
        const flattened = registers(
          name,
          (n) => new RegExp(`flattenAccessRules\\(\\s*${n}\\s*\\)`),
        );
        if (!flattened && !(await usedByContract({ file: defFile, name }))) {
          unregistered.push(`${path.relative(REPO_ROOT, defFile)}: ${name}`);
        }
      }
    }
    expect(unregistered).toEqual([]);
  });

  it("no two distinct rules share a qualified id", async () => {
    const byId = new Map<string, object>();
    const duplicates: string[] = [];
    const seen = new Set<object>();
    const visit = (value: unknown): void => {
      if (typeof value !== "object" || value === null || seen.has(value)) return;
      seen.add(value);
      const record = value as Record<string, unknown>;
      if (
        typeof record["id"] === "string" &&
        typeof record["pluginId"] === "string" &&
        typeof record["resource"] === "string" &&
        typeof record["level"] === "string"
      ) {
        const id = `${record["pluginId"]}.${record["id"]}`;
        const existing = byId.get(id);
        if (existing && existing !== value) duplicates.push(id);
        byId.set(id, value);
        return;
      }
      for (const child of Object.values(record)) visit(child);
    };
    for (const defFile of accessDefFiles) visit(await import(defFile));
    expect(duplicates).toEqual([]);
  });
});
