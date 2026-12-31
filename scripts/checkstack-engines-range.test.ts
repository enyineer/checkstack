import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob, semver } from "bun";

/**
 * Guard: a first-party package's `checkstack.engines` range must accept the
 * release it ships in.
 *
 * `plugin-pack` refuses a plugin whose engines range excludes the Checkstack
 * release its `@checkstack/*` dependencies belong to. The repo check runs on
 * the unstamped workspace versions, so it cannot see this; only the release
 * job's version stamp does. Thirteen new packages carried a copied
 * `"^0.149.0"` and every one of them was refused when publishing 1.0.0-rc.13.
 *
 * First-party packages are versioned with the platform, so the simplest valid
 * state is no engines range at all (what every other package does); a package
 * that declares one must accept the release line below.
 */
const ROOT = path.join(import.meta.dir, "..");
const RELEASE_LINE = "1.0.0";

export function findExcludingEngines({
  manifests,
  release,
}: {
  manifests: { file: string; engines: string | undefined }[];
  release: string;
}): string[] {
  return manifests
    .filter(({ engines }) => engines !== undefined)
    .filter(({ engines }) => !semver.satisfies(release, engines!))
    .map(({ file, engines }) => `${file}: checkstack.engines "${engines}"`);
}

describe("checkstack.engines ranges", () => {
  it("flags a range that excludes the release line", () => {
    expect(
      findExcludingEngines({
        manifests: [
          { file: "a/package.json", engines: "^0.149.0" },
          { file: "b/package.json", engines: "^1.0.0" },
          { file: "c/package.json", engines: undefined },
        ],
        release: RELEASE_LINE,
      }),
    ).toEqual(['a/package.json: checkstack.engines "^0.149.0"']);
  });

  it(`every package accepts Checkstack ${RELEASE_LINE}`, () => {
    const manifests: { file: string; engines: string | undefined }[] = [];
    for (const file of new Glob("{core,plugins}/*/package.json").scanSync({
      cwd: ROOT,
    })) {
      const pkg = JSON.parse(readFileSync(path.join(ROOT, file), "utf8")) as {
        checkstack?: { engines?: string };
      };
      manifests.push({ file, engines: pkg.checkstack?.engines });
    }
    expect(manifests.length).toBeGreaterThan(50);
    expect(
      findExcludingEngines({ manifests, release: RELEASE_LINE }),
    ).toEqual([]);
  });
});
