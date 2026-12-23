import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * Guard: what `bun publish` ships is what the package promises.
 *
 * Every test in this repository reads the source tree. An author gets the
 * tarball, where a file can be missing for two reasons nobody sees here: the
 * `files` list leaves it out, or npm and Bun never pack a file of that name
 * (`.gitignore`, `.npmrc`, `bunfig.toml`). So this packs every published package
 * (a dry run) and checks its entry points and its other files against the list.
 */
const ROOT = path.resolve(import.meta.dirname, "..");

/** Left out of a tarball whatever `files` says. */
const NEVER_PACKED = new Set([".gitignore", ".npmignore", ".npmrc", "bunfig.toml"]);
const SKIPPED_DIRS = new Set(["node_modules", ".tsbuild", "dist", ".turbo", ".checkstack"]);

interface Manifest {
  name: string;
  private?: boolean;
  main?: string;
  types?: string;
  bin?: string | Record<string, string>;
  exports?: unknown;
  description?: string;
  checkstack?: { type?: string; publicApi?: boolean };
}

interface PublishedPackage {
  dir: string;
  manifest: Manifest;
  packed: Set<string>;
}

function publishedPackages(): PublishedPackage[] {
  return ["core", "plugins"].flatMap((group) =>
    fs
      .readdirSync(path.join(ROOT, group))
      .filter((name) => !name.startsWith("_"))
      .map((name) => path.join(ROOT, group, name))
      .filter((dir) => fs.existsSync(path.join(dir, "package.json")))
      .flatMap((dir) => {
        const manifest = JSON.parse(
          fs.readFileSync(path.join(dir, "package.json"), "utf8"),
        ) as Manifest;
        if (manifest.private) return [];
        const pack = spawnSync("bun", ["pm", "pack", "--dry-run"], {
          cwd: dir,
          encoding: "utf8",
          maxBuffer: 64 * 1024 * 1024,
        });
        if (pack.status !== 0) {
          throw new Error(`bun pm pack failed for ${manifest.name}: ${pack.stderr}`);
        }
        const packed = new Set(
          [...pack.stdout.matchAll(/^packed \S+ (.+)$/gm)].map((match) => match[1]!),
        );
        return [{ dir, manifest, packed }];
      }),
  );
}

/** Every file the manifest points at. */
function entryFiles({ manifest }: { manifest: Manifest }): string[] {
  const files: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === "string") files.push(value);
    else if (typeof value === "object" && value !== null) {
      Object.values(value).forEach(collect);
    }
  };
  collect([manifest.main, manifest.types, manifest.bin, manifest.exports]);
  return files
    .filter((file) => !file.includes("*"))
    .map((file) => file.replace(/^\.\//, ""));
}

/** Files with a name that is never packed, below the package's root. */
function unpackableFiles({ dir, base = dir }: { dir: string; base?: string }): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return SKIPPED_DIRS.has(entry.name) ? [] : unpackableFiles({ dir: full, base });
    }
    const file = path.relative(base, full);
    if (!NEVER_PACKED.has(entry.name) || dir === base) return [];
    // A test preload next to the sources is for this repository's runs only.
    const ownBunfig = entry.name === "bunfig.toml" && !file.includes("templates");
    return ownBunfig ? [] : [file];
  });
}

const packages = publishedPackages();

describe("published packages", () => {
  it("covers the packages of the repository", () => {
    expect(packages.length).toBeGreaterThan(250);
  });

  it("say whether plugin authors compile against them, when that is possible", () => {
    // Runtime plugins and the host are never imported; everything else has to
    // decide, so the API report cannot miss a package nobody thought of.
    const undecided = packages
      .filter(({ manifest }) =>
        ["common", "backend-api", "tooling"].includes(manifest.checkstack?.type ?? ""),
      )
      .filter(({ manifest }) => typeof manifest.checkstack?.publicApi !== "boolean")
      .map(({ manifest }) => manifest.name);
    expect(undecided).toEqual([]);

    // What a scaffold or a contribution imports is public by definition.
    const closed = packages
      .filter(({ manifest }) => /-(?:common|backend-api)$|^@checkstack\/(?:test-utils|queue-api|cache-api)/.test(manifest.name))
      .filter(({ manifest }) => manifest.checkstack?.publicApi !== true)
      .map(({ manifest }) => manifest.name);
    expect(closed).toEqual([]);
  });

  it("have a README and a description on npm", () => {
    const silent = packages
      .filter(({ manifest }) => manifest.checkstack?.publicApi !== undefined)
      .filter(({ manifest, packed }) => !packed.has("README.md") || !manifest.description)
      .map(({ manifest }) => manifest.name);
    expect(silent).toEqual([]);
  });

  it("ship every file their manifest points at", () => {
    const missing = packages.flatMap(({ manifest, packed }) =>
      entryFiles({ manifest })
        .filter((file) => !packed.has(file) && !file.startsWith("dist/"))
        .map((file) => `${manifest.name}: ${file}`),
    );
    expect(missing).toEqual([]);
  });

  it("hold no file whose name is silently left out of the tarball", () => {
    const dropped = packages.flatMap(({ dir, manifest }) =>
      unpackableFiles({ dir }).map((file) => `${manifest.name}: ${file}`),
    );
    expect(dropped).toEqual([]);
  });
});
