/** Reads what the changeset checks look at: the workspace packages and the pending changesets. */
import { readdir } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { WorkspacePackage } from "./check-changesets.logic";

const ROOT = path.join(import.meta.dirname, "..");

const manifestSchema = z.object({
  name: z.string(),
  version: z.string().default("0.0.0"),
  private: z.boolean().default(false),
});

export async function readWorkspacePackages(): Promise<WorkspacePackage[]> {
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

export async function readPendingChangesets(): Promise<
  { file: string; content: string }[]
> {
  const dir = path.join(ROOT, ".changeset");
  const entries = await readdir(dir);
  const files = entries.filter(
    (file) => file.endsWith(".md") && file !== "README.md",
  );
  return Promise.all(
    files.map(async (file) => ({
      file,
      content: await Bun.file(path.join(dir, file)).text(),
    })),
  );
}
