/**
 * CI guard: every pending changeset parses for `changeset version`.
 * Usage: bun run check:changesets
 */
import { readdir } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  findChangesetIssues,
  findPackagesLeftBelowOne,
  type WorkspacePackage,
} from "./check-changesets.logic";

const ROOT = path.join(import.meta.dirname, "..");

const manifestSchema = z.object({
  name: z.string(),
  version: z.string().default("0.0.0"),
  private: z.boolean().default(false),
});

async function workspacePackages(): Promise<WorkspacePackage[]> {
  const packages: WorkspacePackage[] = [];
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
      packages.push(manifestSchema.parse(await file.json()));
    }
  }
  return packages;
}

async function main() {
  const packages = await workspacePackages();
  const names = new Set(packages.map((pkg) => pkg.name));
  const dir = path.join(ROOT, ".changeset");
  const entries = await readdir(dir);
  const files = entries.filter(
    (file) => file.endsWith(".md") && file !== "README.md",
  );
  const issues = [];
  const changesets: string[] = [];
  for (const file of files) {
    const content = await Bun.file(path.join(dir, file)).text();
    changesets.push(content);
    issues.push(
      ...findChangesetIssues({ file, content, workspacePackages: names }),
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
  const leftBelowOne = findPackagesLeftBelowOne({ packages, changesets });
  if (leftBelowOne.length > 0) {
    // Not an error: `bun run create` makes such a package, and a new plugin has
    // to pass the checks as it was created.
    console.warn(
      `! Checkstack 1.0 releases every public package as 1.0, but no changeset bumps these major: ${leftBelowOne.join(", ")}. Add them to .changeset/release-1-0-0.md before the release.`,
    );
  }
  console.log(`✓ ${files.length} changesets are valid.`);
}

await main();
