import fs from "node:fs";
import path from "node:path";

/** Read and parse a JSON file. */
export function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

/**
 * Walk up from `start` to the workspace root (the nearest `package.json` with a
 * `workspaces` field). `undefined` when there is none (a standalone package).
 */
export function findWorkspaceRoot({
  start,
}: {
  start: string;
}): string | undefined {
  let dir = start;
  while (dir !== path.dirname(dir)) {
    const pkgJsonPath = path.join(dir, "package.json");
    if (fs.existsSync(pkgJsonPath)) {
      const pkg = readJson<{ workspaces?: unknown }>(pkgJsonPath);
      if (pkg.workspaces) return dir;
    }
    dir = path.dirname(dir);
  }
  return undefined;
}

/**
 * Scan every workspace package of the workspace containing `cwd` and build a
 * `name -> dir` map. Empty when no workspace ancestor exists. Bun/npm globs are
 * typically `core/*` or `plugins/*`; the direct child layer is resolved, deeper
 * nesting is not supported.
 */
export function buildWorkspaceMap({ cwd }: { cwd: string }): Map<string, string> {
  const result = new Map<string, string>();
  const root = findWorkspaceRoot({ start: cwd });
  if (!root) return result;

  const rootPkg = readJson<{ workspaces?: string[] | { packages?: string[] } }>(
    path.join(root, "package.json"),
  );
  const patterns = Array.isArray(rootPkg.workspaces)
    ? rootPkg.workspaces
    : (rootPkg.workspaces?.packages ?? []);

  for (const pattern of patterns) {
    const baseDir = pattern.replace(/\/\*$/, "");
    const absBase = path.join(root, baseDir);
    if (!fs.existsSync(absBase)) continue;
    for (const entry of fs.readdirSync(absBase, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(absBase, entry.name);
      const pkgJsonPath = path.join(dir, "package.json");
      if (!fs.existsSync(pkgJsonPath)) continue;
      const pkg = readJson<{ name?: string }>(pkgJsonPath);
      if (pkg.name) result.set(pkg.name, dir);
    }
  }

  return result;
}
