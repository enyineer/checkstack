/**
 * CI guard: every pending changeset parses for `changeset version`.
 * Usage: bun run check:changesets
 */
import { readdir } from "node:fs/promises";
import path from "node:path";
import { findChangesetIssues } from "./check-changesets.logic";

const ROOT = path.join(import.meta.dirname, "..");

async function workspacePackages(): Promise<Set<string>> {
  const names = new Set<string>();
  for (const workspace of ["core", "plugins"]) {
    const entries = await readdir(path.join(ROOT, workspace), {
      withFileTypes: true,
    });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const file = Bun.file(
        path.join(ROOT, workspace, entry.name, "package.json"),
      );
      if (!(await file.exists())) continue;
      const pkg = (await file.json()) as { name?: string };
      if (pkg.name) names.add(pkg.name);
    }
  }
  return names;
}

async function main() {
  const packages = await workspacePackages();
  const dir = path.join(ROOT, ".changeset");
  const entries = await readdir(dir);
  const files = entries.filter(
    (file) => file.endsWith(".md") && file !== "README.md",
  );
  const issues = [];
  for (const file of files) {
    const content = await Bun.file(path.join(dir, file)).text();
    issues.push(
      ...findChangesetIssues({ file, content, workspacePackages: packages }),
    );
  }
  if (issues.length > 0) {
    for (const issue of issues) {
      console.error(`✗ .changeset/${issue.file}: ${issue.message}`);
    }
    throw new Error(
      `${issues.length} malformed changeset entr${issues.length === 1 ? "y" : "ies"}`,
    );
  }
  console.log(`✓ ${files.length} changesets are valid.`);
}

await main();
