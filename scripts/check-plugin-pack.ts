#!/usr/bin/env bun
/**
 * Plugin-pack guard (CI). The release refuses to publish a package whose
 * `plugin-pack --validate-only` (the plugin doctor) reports findings, and it
 * only finds out mid-publish, leaving a partly published release. This runs
 * the same validation on every package the release would validate, so a
 * finding fails the PR instead.
 *
 * Exit 0 = clean, 1 = at least one package has findings.
 * Run: `bun run check:plugin-pack`.
 */

import { Glob } from "bun";
import path from "node:path";
import { isValidatedOnPublish } from "./check-plugin-pack.logic";

const ROOT = path.resolve(import.meta.dir, "..");
const PLUGIN_PACK = path.join(ROOT, "core/scripts/src/commands/plugin-pack.ts");
const CONCURRENCY = 6;

async function listPackages(): Promise<Array<{ name: string; dir: string }>> {
  const found: Array<{ name: string; dir: string }> = [];
  for (const pattern of ["core/*/package.json", "plugins/*/package.json"]) {
    for await (const file of new Glob(pattern).scan({ cwd: ROOT })) {
      const selected = isValidatedOnPublish({
        packageJson: await Bun.file(path.join(ROOT, file)).json(),
      });
      if (selected) found.push({ ...selected, dir: path.join(ROOT, path.dirname(file)) });
    }
  }
  return found.toSorted((a, b) => a.name.localeCompare(b.name));
}

async function validate({ dir }: { dir: string }): Promise<{ ok: boolean; output: string }> {
  const proc = Bun.spawn(["bun", "run", PLUGIN_PACK, "--validate-only", "--cwd", dir], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { ok: code === 0, output: `${stdout}${stderr}`.trim() };
}

const packages = await listPackages();
const failures: Array<{ name: string; output: string }> = [];
let next = 0;
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    while (next < packages.length) {
      const pkg = packages[next++];
      const result = await validate({ dir: pkg.dir });
      if (!result.ok) failures.push({ name: pkg.name, output: result.output });
    }
  }),
);

if (failures.length > 0) {
  for (const failure of failures.toSorted((a, b) => a.name.localeCompare(b.name))) {
    console.error(`\n✗ ${failure.name}\n${failure.output}`);
  }
  console.error(
    `\n${failures.length} of ${packages.length} package(s) would be refused by the release (plugin-pack --validate-only).`,
  );
  process.exit(1);
}
console.log(`✓ ${packages.length} package(s) pass plugin-pack validation.`);
