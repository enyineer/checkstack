/**
 * Build every CORE frontend plugin that ships a public Module Federation remote
 * (`checkstack.publicRemote: true` in its package.json) into `dist/` with an
 * `mf-manifest.json` + `remoteEntry.js`, so the backend can serve it under
 * `/assets/plugins/<name>/` to the lean public status-page bundle.
 *
 * Which packages: see `findPublicRemotes`.
 *
 * Wired into `Dockerfile` (builder stage) and the e2e `pretest:e2e`, both of
 * which otherwise build only the host frontend. NODE_ENV=production is forced so
 * the MF Vite plugin emits the remote (it skips it under NODE_ENV=test).
 */
import path from "node:path";
import { spawnSync } from "node:child_process";
import { findPublicRemotes } from "./public-remotes.logic";

const repoRoot = path.resolve(import.meta.dir, "..");

const packages = findPublicRemotes({ root: repoRoot }).map(({ name }) => name);
if (packages.length === 0) {
  console.log("[build-public-remotes] no publicRemote plugins found; nothing to build.");
} else {
  console.log(`[build-public-remotes] building ${packages.length} public remote(s): ${packages.join(", ")}`);
  for (const name of packages) {
    console.log(`[build-public-remotes] -> ${name}`);
    const result = spawnSync("bun", ["run", "--filter", name, "build"], {
      cwd: repoRoot,
      stdio: "inherit",
      env: { ...process.env, NODE_ENV: "production" },
    });
    if (result.status !== 0) {
      throw new Error(`[build-public-remotes] build failed for ${name} (exit ${result.status})`);
    }
  }
  console.log("[build-public-remotes] done.");
}
