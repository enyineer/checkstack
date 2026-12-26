import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Guard (WP8 A5): the status-page widgets a plugin owns are drawn by that
 * plugin, from its lean public Module Federation remote, which is what lets the
 * custom-domain bundle (it loads no plugin up front) render them. Getting any
 * link of that chain wrong does not fail a typecheck or a unit test; it makes
 * every published page that uses the widget render a blank block. So the chain
 * is checked end to end, statically:
 *
 *  1. a backend widget that names `rendererRemote: "<package>"` names a
 *     frontend package that exists, is marked `checkstack.publicRemote`, has a
 *     `build` script, a federation `vite.config.ts` exposing the LEAN
 *     `src/public-plugin.tsx` entry, and that entry exists;
 *  2. every `publicRemote` package is built into the image (`COPY ... dist`) and
 *     uploaded by the CI build job the e2e suite downloads;
 *  3. every `publicRemote` package is named by some backend widget (no orphan
 *     remote that nothing loads).
 */
const ROOT = path.join(import.meta.dir, "..");

type Pkg = {
  name?: string;
  scripts?: Record<string, string>;
  checkstack?: { publicRemote?: boolean };
};

function readPackage({ dir }: { dir: string }): Pkg | undefined {
  const file = path.join(ROOT, dir, "package.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Pkg) : undefined;
}

/** `<dir>` of every workspace package under core/ and plugins/. */
function packageDirs(): Map<string, string> {
  const byName = new Map<string, string>();
  for (const file of new Glob("{core,plugins}/*/package.json").scanSync({ cwd: ROOT })) {
    const dir = path.dirname(file);
    const pkg = readPackage({ dir });
    if (pkg?.name) byName.set(pkg.name, dir);
  }
  return byName;
}

/** Every `rendererRemote: "<package>"` a backend source declares. */
function declaredRendererRemotes(): Array<{ file: string; packageName: string }> {
  const out: Array<{ file: string; packageName: string }> = [];
  for (const file of new Glob("{core,plugins}/*-backend/src/**/*.ts").scanSync({ cwd: ROOT })) {
    if (/\.(test|it\.test)\.ts$/.test(file)) continue;
    const text = readFileSync(path.join(ROOT, file), "utf8");
    for (const match of text.matchAll(/^\s*rendererRemote:\s*"([^"]+)"/gm)) {
      out.push({ file, packageName: match[1] ?? "" });
    }
  }
  return out;
}

const packages = packageDirs();
const declared = declaredRendererRemotes();
const publicRemotes = [...packages].filter(
  ([, dir]) => readPackage({ dir })?.checkstack?.publicRemote === true,
);
const dockerfile = readFileSync(path.join(ROOT, "Dockerfile"), "utf8");
const prChecks = readFileSync(path.join(ROOT, ".github/workflows/pr-checks.yml"), "utf8");

describe("guard: public renderer remotes", () => {
  it("finds the backend widgets that declare a remote", () => {
    expect(declared.length).toBeGreaterThanOrEqual(7);
  });

  for (const packageName of new Set(declared.map((d) => d.packageName))) {
    describe(packageName, () => {
      const dir = packages.get(packageName);

      it("is an existing workspace package", () => {
        expect(dir).toBeDefined();
      });
      if (!dir) return;
      const pkg = readPackage({ dir });

      it("is marked checkstack.publicRemote and has a build script", () => {
        expect(pkg?.checkstack?.publicRemote).toBe(true);
        expect(pkg?.scripts?.build).toBeDefined();
      });

      it("builds the LEAN public entry as its federation remote", () => {
        const vite = readFileSync(path.join(ROOT, dir, "vite.config.ts"), "utf8");
        expect(vite).toContain("defineFederationRemote");
        expect(vite).toContain('entry: "./src/public-plugin.tsx"');
        expect(vite).toContain('sharedSet: "lean"');
        expect(existsSync(path.join(ROOT, dir, "src/public-plugin.tsx"))).toBe(true);
      });
    });
  }

  for (const [packageName, dir] of publicRemotes) {
    describe(`${packageName} (public remote)`, () => {
      it("is named by a backend widget (an orphan remote is never loaded)", () => {
        expect(declared.some((d) => d.packageName === packageName)).toBe(true);
      });

      it("is copied into the runtime image", () => {
        expect(dockerfile).toContain(`COPY --from=builder /app/${dir}/dist ./${dir}/dist`);
      });

      it("is uploaded by the CI build the e2e job downloads", () => {
        expect(prChecks).toContain(`${dir}/dist`);
      });
    });
  }
});
