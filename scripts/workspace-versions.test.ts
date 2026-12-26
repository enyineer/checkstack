import { expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { z } from "zod";

const ROOT = path.resolve(import.meta.dirname, "..");
const deps = z.record(z.string(), z.string()).optional();
const PackageJsonSchema = z.object({
  name: z.string().optional(),
  dependencies: deps,
  devDependencies: deps,
  peerDependencies: deps,
});

it("workspace packages depend on each other with workspace:*", () => {
  // Regression: two packages pinned "^0.1.5" of a package in this repo. After
  // its next major the install would have fetched the old one from npm.
  const manifests = [...new Glob("{core,plugins}/*/package.json").scanSync({ cwd: ROOT })].map(
    (file) => PackageJsonSchema.parse(JSON.parse(readFileSync(path.join(ROOT, file), "utf8"))),
  );
  const own = new Set(manifests.map(({ name }) => name));
  const bad = manifests.flatMap((manifest) =>
    [manifest.dependencies, manifest.devDependencies, manifest.peerDependencies]
      .flatMap((entries) => Object.entries(entries ?? {}))
      .filter(([name, version]) => own.has(name) && !version.startsWith("workspace:"))
      .map(([name, version]) => `${manifest.name}: ${name}@${version}`),
  );
  expect(manifests.length).toBeGreaterThan(200);
  expect(bad).toEqual([]);
});
