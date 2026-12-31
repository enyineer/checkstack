import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { viteBuildCommand } from "./plugin-build";

const REPO_ROOT = path.resolve(import.meta.dir, "../../../..");

/** Every file under a source root that builds a frontend remote. */
function* remotePackages(): Generator<string> {
  for (const pattern of [
    "core/*/vite.config.ts",
    "plugins/*/vite.config.ts",
  ]) {
    for (const file of new Bun.Glob(pattern).scanSync(REPO_ROOT)) {
      const source = fs.readFileSync(path.join(REPO_ROOT, file), "utf8");
      if (source.includes("defineFederationRemote")) yield path.dirname(file);
    }
  }
}

describe("viteBuildCommand", () => {
  it("runs the package's own Vite under Bun, without auto-install or the removed loader", () => {
    const cwd = path.join(REPO_ROOT, "core/voice-frontend");
    const [runtime, noInstall, vite, ...rest] = viteBuildCommand({
      cwd,
      args: ["--outDir", "out"],
    });
    expect(runtime).toBe(process.execPath);
    expect(noInstall).toBe("--no-install");
    expect(fs.existsSync(vite!)).toBe(true);
    expect(rest).toEqual([
      "build",
      "--configLoader",
      "native",
      "--outDir",
      "out",
    ]);
  });

  it("is how every frontend remote in the repo is built", () => {
    const packages = [...remotePackages()];
    expect(packages.length).toBeGreaterThan(0);
    for (const directory of packages) {
      const { scripts } = JSON.parse(
        fs.readFileSync(path.join(REPO_ROOT, directory, "package.json"), "utf8"),
      ) as { scripts: Record<string, string> };
      expect(`${directory}: ${scripts.build}`).toBe(
        `${directory}: checkstack-scripts plugin-build`,
      );
    }
  });
});
