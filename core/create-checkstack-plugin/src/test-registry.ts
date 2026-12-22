/**
 * The registry of the external-plugin integration tests: the CURRENT tree's
 * packages, served as the tarballs `bun publish` makes of them.
 *
 * Two modes. CI boots Verdaccio and publishes in a step of its own (so a publish
 * failure is attributed clearly) and presets `CHECKSTACK_SCAFFOLD_REGISTRY`; a
 * local run starts one, publishes and stops it.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildNpmrc,
  buildVerdaccioConfig,
  ciRegistryToken,
  createRegistryUser,
  DEFAULT_REGISTRY_URL,
  discoverWorkspacePackages,
  findMonorepoRoot,
  publishWorkspacePackages,
  startVerdaccio,
} from "./local-registry";

export interface TestRegistry {
  url: string;
  /** A temp directory of this run, removed by `stop`. */
  tmpRoot: string;
  /**
   * The environment that takes the `@checkstack/*` packages from the registry and
   * every other one from npm, where an author gets it too (Verdaccio answers for
   * a thousand packages of npm many times slower). The install cache
   * is this run's own: Bun caches by name and version, so the shared one would
   * serve a tarball published by an earlier run of the same version.
   */
  env: Record<string, string>;
  /** Added for `bunx create-checkstack-plugin`, whose name has no scope to go by. */
  cliEnv: Record<string, string>;
  stop(): Promise<void>;
}

export async function startTestRegistry({
  prefix,
}: {
  /** Names the temp directory. */
  prefix: string;
}): Promise<TestRegistry> {
  // The real path: Bun compares paths, and macOS' temp directory is a link.
  const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  const cacheDir = path.join(tmpRoot, "bun-cache");
  fs.mkdirSync(cacheDir);
  const publishNpmrc = path.join(tmpRoot, ".npmrc-publish");
  const installNpmrc = path.join(tmpRoot, ".npmrc");
  const provided = process.env.CHECKSTACK_SCAFFOLD_REGISTRY;
  const url = provided ?? DEFAULT_REGISTRY_URL;
  let stopRegistry = async (): Promise<void> => {};

  let token = provided ? ciRegistryToken() : undefined;

  if (!provided) {
    const storageDir = path.join(tmpRoot, "verdaccio-storage");
    const configPath = path.join(tmpRoot, "verdaccio.yaml");
    fs.mkdirSync(storageDir);
    fs.writeFileSync(configPath, buildVerdaccioConfig({ storageDir }));
    const registry = await startVerdaccio({ configPath, url });
    stopRegistry = registry.stop;
    token = await createRegistryUser({ url });
    fs.writeFileSync(publishNpmrc, buildNpmrc({ registryUrl: url, token }));
    const outcomes = publishWorkspacePackages({
      packages: discoverWorkspacePackages({
        monorepoRoot: findMonorepoRoot({
          from: path.dirname(fileURLToPath(import.meta.url)),
        }),
      }),
      registryUrl: url,
      npmrcPath: publishNpmrc,
      env: { ...process.env, BUN_INSTALL_CACHE_DIR: cacheDir },
    });
    const failed = outcomes.filter((outcome) => outcome.status !== 0);
    if (failed.length > 0) {
      await registry.stop();
      throw new Error(
        `publish failures:\n${failed.map((f) => `${f.name}: ${f.stderr}`).join("\n")}`,
      );
    }
  }

  fs.writeFileSync(
    installNpmrc,
    [
      `@checkstack:registry=${url}/`,
      ...(token ? [`//${new URL(url).host}/:_authToken=${token}`] : []),
      "",
    ].join("\n"),
  );
  return {
    url,
    tmpRoot,
    env: {
      NPM_CONFIG_USERCONFIG: installNpmrc,
      BUN_INSTALL_CACHE_DIR: cacheDir,
    },
    cliEnv: { BUN_CONFIG_REGISTRY: url },
    stop: async () => {
      await stopRegistry();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    },
  };
}

/**
 * The environment of a newcomer: a shell with Bun and git in it, no Node, and
 * nothing Checkstack knows. A tool or a variable CI has for other tests (npm, a
 * database, an encryption key) must not hide that an author's first run needs it.
 */
export function bareEnv({
  tmpRoot,
  extra = {},
}: {
  /** Where the directory with the allowed tools is created. */
  tmpRoot: string;
  extra?: Record<string, string>;
}): NodeJS.ProcessEnv {
  const bin = path.join(tmpRoot, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const git = Bun.which("git");
  if (!git) throw new Error("git is not installed");
  for (const [name, target] of [
    ["bun", process.execPath],
    // Bun acts as `bunx` when it is called by that name.
    ["bunx", process.execPath],
    ["git", git],
  ] as const) {
    fs.symlinkSync(target, path.join(bin, name));
  }
  const { HOME = os.homedir(), TMPDIR, LANG } = process.env;
  return {
    PATH: [bin, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(path.delimiter),
    HOME,
    ...(TMPDIR ? { TMPDIR } : {}),
    ...(LANG ? { LANG } : {}),
    // A CI runner has no git identity; the scaffolder commits with it.
    GIT_AUTHOR_NAME: "Ada",
    GIT_AUTHOR_EMAIL: "ada@acme.example",
    GIT_COMMITTER_NAME: "Ada",
    GIT_COMMITTER_EMAIL: "ada@acme.example",
    ...extra,
  } as NodeJS.ProcessEnv;
}

/** Run a command to its end; throws with its output when it fails. */
export function runOrThrow({
  command,
  cwd,
  env,
  timeoutMs = 600_000,
}: {
  command: readonly [string, ...string[]];
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs?: number;
}): string {
  const [file, ...args] = command;
  const result = spawnSync(file, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  if (result.status !== 0) {
    throw new Error(
      `\`${command.join(" ")}\` failed in ${cwd} (${result.error?.message ?? `exit code ${result.status}`}):\n${output}`,
    );
  }
  return output;
}
