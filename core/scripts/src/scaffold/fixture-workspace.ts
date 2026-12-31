import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

/**
 * A throwaway workspace the scaffold guards render plugins into and then run
 * the real tools on (doctor, `tsgo`, `bun test`). It stands in for what a
 * third-party author has: their own repo, the platform's published packages in
 * `node_modules`.
 *
 * It lives INSIDE the repo (`core/scripts/.scaffold-fixtures/<id>`, git-ignored,
 * no workspace glob matches it) so the platform's source is on disk, and gets a
 * `node_modules` made of symlinks to the platform's workspace packages (and the
 * third-party packages they use): no `bun install`, so the lockfile and the
 * shared `node_modules` are never touched. Always `dispose()` it.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The repo root (this file is `core/scripts/src/scaffold/`). */
export const REPO_ROOT = path.resolve(HERE, "..", "..", "..", "..");

const FIXTURES_DIR = path.join(REPO_ROOT, "core", "scripts", ".scaffold-fixtures");

const manifestSchema = z.looseObject({
  name: z.string().optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
  peerDependencies: z.record(z.string(), z.string()).optional(),
});

function readManifest({ dir }: { dir: string }) {
  return manifestSchema.parse(
    JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")),
  );
}

/** Every package dir directly under `parent` that has a package.json. */
function packageDirsIn({ parent }: { parent: string }): string[] {
  if (!fs.existsSync(parent)) return [];
  return fs
    .readdirSync(parent, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        entry.name !== "node_modules" &&
        fs.existsSync(path.join(parent, entry.name, "package.json")),
    )
    .map((entry) => path.join(parent, entry.name));
}

/** `name -> dir` of the repo's workspace packages (`core/*` and `plugins/*`). */
export function repoWorkspacePackages(): Map<string, string> {
  const packages = new Map<string, string>();
  for (const parent of ["core", "plugins"]) {
    for (const dir of packageDirsIn({ parent: path.join(REPO_ROOT, parent) })) {
      const name = readManifest({ dir }).name;
      if (name) packages.set(name, dir);
    }
  }
  return packages;
}

/** A third-party package as installed for the repo: the root copy, else a workspace package's own. */
function findInstalledPackage({
  name,
  workspace,
}: {
  name: string;
  workspace: ReadonlyMap<string, string>;
}): string | undefined {
  const candidates = [
    path.join(REPO_ROOT, "node_modules", name),
    ...[...workspace.values()].map((dir) => path.join(dir, "node_modules", name)),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return fs.realpathSync(candidate);
  }
  return undefined;
}

function symlinkInto({
  nodeModules,
  name,
  target,
}: {
  nodeModules: string;
  name: string;
  target: string;
}): void {
  const link = path.join(nodeModules, name);
  if (fs.existsSync(link)) return;
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.symlinkSync(target, link, "dir");
}

export interface FixtureWorkspace {
  /** Absolute path of the workspace root. */
  root: string;
  /**
   * The location to hand `scaffold*` as `mode.location` (relative to the repo
   * root, with `rootDir: REPO_ROOT`): the scaffold then lands in `root` and its
   * `engines` come from the repo's own release.
   */
  location: string;
  /** Absolute dirs of the packages scaffolded into the workspace. */
  packageDirs(): string[];
  /**
   * Make every dependency the scaffolded packages declare resolvable from the
   * workspace: platform packages and fixture siblings by symlink, third-party
   * packages from where the repo installed them. Call after scaffolding.
   */
  linkDependencies(): void;
  /** Remove the workspace. Safe to call twice. */
  dispose(): void;
}

/** Create an empty fixture workspace. Removes a leftover of the same id first. */
export function createFixtureWorkspace({ id }: { id: string }): FixtureWorkspace {
  const root = path.join(FIXTURES_DIR, id);
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  // The workspace marker doctor uses to find the sibling packages of a plugin.
  fs.writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({ name: `scaffold-fixture-${id}`, private: true, workspaces: ["./*"] }),
  );

  const packageDirs = () => packageDirsIn({ parent: root });

  return {
    root,
    location: path.relative(REPO_ROOT, root),
    packageDirs,
    linkDependencies() {
      const workspace = repoWorkspacePackages();
      const nodeModules = path.join(root, "node_modules");
      fs.mkdirSync(nodeModules, { recursive: true });
      const own = new Map<string, string>();
      for (const dir of packageDirs()) {
        const name = readManifest({ dir }).name;
        if (name) own.set(name, dir);
      }
      for (const [name, dir] of own) {
        symlinkInto({ nodeModules, name, target: dir });
      }
      const wanted = new Set<string>();
      for (const dir of own.values()) {
        const manifest = readManifest({ dir });
        for (const section of [
          manifest.dependencies,
          manifest.devDependencies,
          manifest.peerDependencies,
        ]) {
          for (const name of Object.keys(section ?? {})) wanted.add(name);
        }
      }
      // The platform's own packages, then the third-party packages they pull in.
      // `@types/*` of a dependency are resolved the same way.
      for (const name of wanted) {
        if (own.has(name)) continue;
        const platform = workspace.get(name);
        const target = platform ?? findInstalledPackage({ name, workspace });
        if (!target) {
          throw new Error(
            `Cannot link '${name}' into the fixture workspace: it is neither a platform package nor installed in the repo.`,
          );
        }
        symlinkInto({ nodeModules, name, target });
      }
    },
    dispose() {
      fs.rmSync(root, { recursive: true, force: true });
      if (
        fs.existsSync(FIXTURES_DIR) &&
        fs.readdirSync(FIXTURES_DIR).length === 0
      ) {
        fs.rmSync(FIXTURES_DIR, { recursive: true, force: true });
      }
    },
  };
}
