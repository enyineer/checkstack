#!/usr/bin/env bun
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { create as tarCreate } from "tar";
import {
  pluginBundleManifestSchema,
  type InstallPackageMetadata,
  type PluginBundleManifest,
} from "@checkstack/common";
import { hasFrontendPart } from "@checkstack/common/host";
import { runDoctor } from "../doctor/doctor";
import { readPluginIdFromCode } from "../doctor/plugin-id-from-code";
import { describePackages, formatReport } from "../doctor/report";
import { buildWorkspaceMap, readJson } from "../utils/workspace";
import {
  rewriteWorkspaceVersions,
  type RewritablePackageJson,
} from "../scaffold/rewrite-workspace-versions";
import { createWorkspaceMapResolver } from "../scaffold/resolve-versions";

/**
 * `plugin-pack` CLI.
 *
 * Two modes:
 *   - default (per-package): packs the cwd into a single `.tgz` matching what
 *     `bun pm pack` would produce, with extra metadata validation. This is
 *     what gets uploaded to npm. A single-package plugin
 *     (`checkstack.type: "plugin"`) is always packed this way: one tarball
 *     carries its common, backend and frontend parts (the frontend remote is
 *     built into `dist/` first), and the installer splits it again.
 *   - `--bundle`: packs the cwd's primary package + every sibling listed in
 *     `package.json#checkstack.bundle`, then wraps them into an outer tarball
 *     containing `bundle.json` + `packages/<name>-<version>.tgz`. This is the
 *     artifact attached to a GitHub release / uploaded directly via the
 *     plugin manager UI.
 *
 * Both modes first run `doctor` (the platform's auditors: manifest, entry
 * points, plugin id, AI exposure, IA placement, API docs, gates, bounds) and
 * refuse to pack while it has findings. Then every package is typechecked and
 * linted (`--skip-checks` when CI already did). The plugin id lives in code:
 * the packed `package.json` carries the id `pluginMetadata` declares, and a
 * source `checkstack.pluginId` that disagrees fails doctor.
 *
 * Workspace-resolution: `workspace:*` deps in any sibling's `package.json` are
 * rewritten to the matching package's actual version before packing. Resolution
 * walks the nearest ancestor `package.json` containing a `workspaces` field;
 * if none is found we treat the cwd as standalone (no rewriting needed).
 */

interface Args {
  bundle: boolean;
  /** Where tarballs go. Unset: `./dist`, or `.checkstack/pack` for a single-package plugin. */
  outDir: string | undefined;
  cwd: string;
  validateOnly: boolean;
  /** Skip the typecheck and lint of each package (CI already ran them). */
  skipChecks: boolean;
}

export async function runPluginPack(rawArgs: string[]): Promise<number> {
  const args = parseArgs(rawArgs);

  // Doctor ABOVE pack: the install-time manifest validation plus every auditor
  // the platform's own CI runs, so the user sees all findings immediately.
  let report;
  try {
    report = await runDoctor({ dir: args.cwd });
  } catch (error) {
    console.error(`doctor could not run: ${(error as Error).message}`);
    return 1;
  }
  if (report.findings.length > 0) {
    console.error(formatReport({ report }));
    console.error("\nplugin-pack refuses to pack a plugin with findings.");
    return 1;
  }
  console.log(
    `doctor: ${describePackages({ packages: report.packages }).length} package(s) clean.`,
  );

  const pkg = readJson<InstallPackageMetadata>(
    path.join(args.cwd, "package.json"),
  );
  const isSinglePackage = pkg.checkstack.type === "plugin";
  if (isSinglePackage && args.bundle) {
    console.error(
      "❌ --bundle is for the three-package form. A single-package plugin is already one tarball: run plugin-pack without --bundle.",
    );
    return 1;
  }
  const outDir =
    args.outDir ??
    (isSinglePackage
      ? path.join(args.cwd, SINGLE_PACKAGE_PACK_DIR)
      : path.resolve("dist"));
  if (isSinglePackage && outDirIsShipped({ cwd: args.cwd, outDir })) {
    console.error(
      `❌ --out-dir ${outDir} is inside a directory the packed plugin ships (src, dist, drizzle). Pick another directory (default: .checkstack/pack).`,
    );
    return 1;
  }

  if (args.validateOnly) {
    console.log("✅ Plugin valid.");
    return 0;
  }

  // Pre-pack hooks: typecheck and lint every package that will be packed
  // (the whole bundle in bundle mode, not just the primary).
  if (!args.skipChecks) {
    const toCheck = args.bundle
      ? [
          args.cwd,
          ...(pkg.checkstack.bundle ?? [])
            .filter((name) => name !== pkg.name)
            .map((name) => buildWorkspaceMap({ cwd: args.cwd }).get(name))
            .filter((dir): dir is string => dir !== undefined),
        ]
      : [args.cwd];
    for (const dir of toCheck) {
      try {
        runScriptIfPresent({ cwd: dir, script: "typecheck" });
        runScriptIfPresent({ cwd: dir, script: "lint" });
      } catch (error) {
        console.error(`❌ ${(error as Error).message} (in ${dir})`);
        return 1;
      }
    }
  }

  fs.mkdirSync(outDir, { recursive: true });

  if (args.bundle) {
    const bundleNames = pkg.checkstack.bundle ?? [];
    if (bundleNames.length === 0) {
      console.error(
        "❌ --bundle requires `checkstack.bundle` to be set in package.json.",
      );
      return 1;
    }

    const workspaceMap = buildWorkspaceMap({ cwd: args.cwd });

    const primaryTarball = await packPackage({
      pkgDir: args.cwd,
      outDir: outDir,
      workspaceMap,
    });

    const siblings: { name: string; version: string; tarball: string }[] = [
      {
        name: pkg.name,
        version: pkg.version,
        tarball: `packages/${path.basename(primaryTarball)}`,
      },
    ];

    for (const sibName of bundleNames) {
      if (sibName === pkg.name) continue;
      const sibDir = workspaceMap.get(sibName);
      if (!sibDir) {
        console.error(
          `❌ Bundle sibling '${sibName}' not found in workspace. ` +
            `Make sure it's a peer of the primary package.`,
        );
        return 1;
      }
      const sibTarball = await packPackage({
        pkgDir: sibDir,
        outDir: outDir,
        workspaceMap,
      });
      const sibPkg = readJson<InstallPackageMetadata>(
        path.join(sibDir, "package.json"),
      );
      siblings.push({
        name: sibPkg.name,
        version: sibPkg.version,
        tarball: `packages/${path.basename(sibTarball)}`,
      });
    }

    const manifest: PluginBundleManifest = pluginBundleManifestSchema.parse({
      bundleVersion: 1,
      primary: pkg.name,
      packages: siblings,
    });

    const outerTarball = path.join(
      outDir,
      `${safeFileName(pkg.name)}-${pkg.version}-bundle.tgz`,
    );

    // Lay out files in a tmpdir then `tar.create`.
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), "checkstack-bundle-"));
    try {
      fs.mkdirSync(path.join(stage, "packages"), { recursive: true });
      for (const sib of siblings) {
        fs.copyFileSync(
          path.join(outDir, path.basename(sib.tarball)),
          path.join(stage, sib.tarball),
        );
      }
      fs.writeFileSync(
        path.join(stage, "bundle.json"),
        JSON.stringify(manifest, undefined, 2),
      );
      await tarCreate(
        {
          gzip: true,
          file: outerTarball,
          cwd: stage,
        },
        ["bundle.json", "packages"],
      );
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }

    console.log(`✅ Bundle tarball: ${outerTarball}`);
    return 0;
  }

  // Default mode — single per-package tarball
  const workspaceMap = buildWorkspaceMap({ cwd: args.cwd });
  const tarball = await packPackage({
    pkgDir: args.cwd,
    outDir: outDir,
    workspaceMap,
  });
  console.log(`✅ Tarball: ${tarball}`);
  return 0;
}

/** Where a single-package plugin's tarball goes by default (not shipped in the tarball). */
export const SINGLE_PACKAGE_PACK_DIR = ".checkstack/pack";

/**
 * Whether `outDir` is inside a directory the packed single-package plugin
 * ships: the tarball would then contain itself.
 */
export function outDirIsShipped({
  cwd,
  outDir,
}: {
  cwd: string;
  outDir: string;
}): boolean {
  return ["src", "dist", "drizzle"].some((shipped) => {
    const relative = path.relative(path.join(cwd, shipped), outDir);
    return (
      relative === "" ||
      (!relative.startsWith("..") && !path.isAbsolute(relative))
    );
  });
}

function parseArgs(raw: string[]): Args {
  const args: Args = {
    bundle: false,
    outDir: undefined,
    cwd: process.cwd(),
    validateOnly: false,
    skipChecks: false,
  };
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i];
    switch (a) {
    case "--bundle": {
    args.bundle = true;
    break;
    }
    case "--validate-only": {
    args.validateOnly = true;
    break;
    }
    case "--skip-checks": {
    args.skipChecks = true;
    break;
    }
    case "--out-dir": {
    args.outDir = path.resolve(raw[++i]);
    break;
    }
    case "--cwd": {
    args.cwd = path.resolve(raw[++i]);
    break;
    }
    case "--help": 
    case "-h": {
      printHelp();
      process.exit(0);
    
    break;
    }
    // No default
    }
  }
  return args;
}

function printHelp(): void {
  console.log(`Usage: checkstack-scripts plugin-pack [options]

Packs a Checkstack plugin into a .tgz. Runs doctor first (manifest, plugin
id, AI exposure, IA placement, API docs, gates, bounds) and refuses to pack
while it reports findings, then typechecks and lints every packed package.
Run from the directory containing the plugin's package.json. A single-package
plugin (checkstack.type "plugin") builds its frontend remote and packs into
ONE tarball; --bundle is only for the three-package form.

Options:
  --bundle           Pack the primary plus every sibling declared in
                     package.json#checkstack.bundle into a single outer
                     tarball with a bundle.json manifest.
  --out-dir <dir>    Output directory (default: ./dist; a single-package
                     plugin defaults to ./.checkstack/pack)
  --validate-only    Only run doctor; do not typecheck, lint or pack.
  --skip-checks      Skip the typecheck and lint (use when CI already ran
                     them). Doctor always runs.
  --cwd <dir>        Run as if invoked from <dir> (default: process.cwd())
  --help, -h         Show this message.
`);
}

function runScriptIfPresent({
  cwd,
  script,
  env,
}: {
  cwd: string;
  script: string;
  /** Extra env vars merged over `process.env` for the spawned script. */
  env?: NodeJS.ProcessEnv;
}): void {
  const pkg = readJson<{ scripts?: Record<string, string> }>(
    path.join(cwd, "package.json"),
  );
  if (!pkg.scripts?.[script]) return;
  console.log(`▶ bun run ${script}`);
  const r = spawnSync("bun", ["run", script], {
    cwd,
    stdio: "inherit",
    env: env ? { ...process.env, ...env } : process.env,
  });
  if (r.status !== 0) {
    throw new Error(`bun run ${script} exited with status ${r.status}`);
  }
}

/**
 * Pack a single package into a tarball under `outDir`.
 *
 * Steps:
 *   1. Read package.json
 *   2. Replace `workspace:*` deps with concrete versions from `workspaceMap`
 *   3. Run `bun pm pack` (which produces a tarball using the rewritten
 *      package.json)
 *   4. Restore the original package.json on disk so the developer's source
 *      tree is unchanged
 */
async function packPackage({
  pkgDir,
  outDir,
  workspaceMap,
}: {
  pkgDir: string;
  outDir: string;
  workspaceMap: Map<string, string>;
}): Promise<string> {
  const pkgJsonPath = path.join(pkgDir, "package.json");
  const original = fs.readFileSync(pkgJsonPath, "utf8");
  const pkg = JSON.parse(original) as InstallPackageMetadata &
    RewritablePackageJson;

  // Frontend plugins must be built into a Module Federation remote (vite build
  // → dist/ with mf-manifest.json + remoteEntry + chunks) before packing, so
  // the host can load them at runtime. Built with the ORIGINAL package.json
  // (deps resolve from the installed node_modules); `bun pm pack` then includes
  // the produced dist/. Other package types have no build step.
  if (pkg.checkstack && hasFrontendPart({ type: pkg.checkstack.type })) {
    // Force NODE_ENV=production: the Module Federation Vite plugin skips
    // emitting the remote (no mf-manifest.json) when NODE_ENV is "test" — e.g.
    // when pack runs inside a test runner that sets it. A pack is always a
    // production build.
    runScriptIfPresent({
      cwd: pkgDir,
      script: "build",
      env: { NODE_ENV: "production" },
    });
  }

  // The plugin id lives in code: write it into the packed manifest so an
  // installed tarball always carries the id `pluginMetadata` declares.
  let idDerived = false;
  if (pkg.checkstack && !pkg.checkstack.pluginId) {
    const pluginId = await readPluginIdFromCode({
      pkgDir,
      type: pkg.checkstack.type,
    });
    if (pluginId) {
      pkg.checkstack.pluginId = pluginId;
      idDerived = true;
    }
  }

  const { rewritten: versionsRewritten, unresolved } =
    await rewriteWorkspaceVersions({
      pkg,
      resolveVersion: createWorkspaceMapResolver({ workspaceMap }),
    });
  const rewritten = versionsRewritten || idDerived;
  if (unresolved.length > 0) {
    const name = unresolved[0];
    throw new Error(
      `Cannot resolve workspace dep '${name}' (declared in '${pkg.name}'). ` +
        `Either move the package into the workspace or replace the workspace range with a concrete version.`,
    );
  }

  try {
    if (rewritten) {
      fs.writeFileSync(pkgJsonPath, JSON.stringify(pkg, undefined, 2));
    }
    const r = spawnSync(
      "bun",
      ["pm", "pack", "--destination", outDir],
      { cwd: pkgDir, stdio: "inherit" },
    );
    if (r.status !== 0) {
      throw new Error(`bun pm pack exited with status ${r.status}`);
    }
  } finally {
    if (rewritten) fs.writeFileSync(pkgJsonPath, original);
  }

  // `bun pm pack` writes `<scope>-<name>-<version>.tgz` (scope-prefix collapsed).
  const expectedName = `${safeFileName(pkg.name)}-${pkg.version}.tgz`;
  const expected = path.join(outDir, expectedName);
  if (!fs.existsSync(expected)) {
    // Fall back: pick the most recently modified tgz in outDir.
    const all = fs
      .readdirSync(outDir)
      .filter((f) => f.endsWith(".tgz"))
      .map((f) => ({
        name: f,
        mtime: fs.statSync(path.join(outDir, f)).mtime.getTime(),
      }))
      .toSorted((a, b) => b.mtime - a.mtime);
    if (all.length === 0) {
      throw new Error(`bun pm pack produced no tarball in ${outDir}`);
    }
    return path.join(outDir, all[0].name);
  }
  return expected;
}

function safeFileName(name: string): string {
  return name.replace(/^@/, "").replaceAll('/', "-");
}

if (import.meta.main) {
  const code = await runPluginPack(process.argv.slice(2));
  process.exit(code);
}
