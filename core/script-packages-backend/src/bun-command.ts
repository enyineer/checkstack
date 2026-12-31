import { trackSubprocess } from "@checkstack/backend-api/sandbox";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawn } from "bun";

/** The part of Bun's `spawn` a package command needs. Injectable for tests. */
export interface SpawnHandle {
  stdout: ReadableStream<Uint8Array>;
  stderr: ReadableStream<Uint8Array>;
  exited: Promise<number>;
}
export interface SpawnOptions {
  cmd: string[];
  cwd: string;
  env: Record<string, string | undefined>;
  stdout: "pipe";
  stderr: "pipe";
}
export type SpawnFn = (options: SpawnOptions) => SpawnHandle;

/**
 * What a package command may see of this process's environment. Bun expands
 * `${NAME}` in `.npmrc`, and install scripts inherit the environment, so the
 * server's own settings (database address, encryption key) must not be there.
 */
const FORWARDED_ENV = [
  "PATH",
  "HOME",
  "TMPDIR",
  "LANG",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
  "NODE_EXTRA_CA_CERTS",
  "NODE_USE_SYSTEM_CA",
  "NODE_TLS_REJECT_UNAUTHORIZED",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
] as const;

export function packageCommandEnv({
  cacheDir,
}: {
  cacheDir: string;
}): Record<string, string> {
  const env: Record<string, string> = { BUN_INSTALL_CACHE_DIR: cacheDir };
  for (const key of FORWARDED_ENV) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

/** Run `bun <args>` for the package store and collect its output. */
export async function runBun({
  args,
  cwd,
  cacheDir,
  spawnFn = (options) => trackSubprocess(spawn(options)),
}: {
  args: string[];
  cwd: string;
  cacheDir: string;
  spawnFn?: SpawnFn;
}): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const proc = spawnFn({
    cmd: [process.execPath, ...args],
    cwd,
    env: packageCommandEnv({ cacheDir }),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, exitCode };
}

/**
 * Write the project Bun installs or audits. Auto-install is off, so a missing
 * package fails at once instead of being fetched when a script imports it.
 */
export async function writeBunProject({
  dir,
  packageJson,
  bunLock,
  npmrc,
}: {
  dir: string;
  packageJson: string;
  bunLock?: string | null;
  npmrc?: string;
}): Promise<void> {
  await mkdir(dir, { recursive: true });
  if (npmrc !== undefined) {
    await writeFile(path.join(dir, ".npmrc"), npmrc, { mode: 0o600 });
  }
  await writeFile(path.join(dir, "package.json"), packageJson);
  await writeFile(
    path.join(dir, "bunfig.toml"),
    '[install]\nauto = "disable"\n',
  );
  if (bunLock) await writeFile(path.join(dir, "bun.lock"), bunLock);
}
