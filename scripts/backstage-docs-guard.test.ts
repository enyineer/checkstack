/**
 * Guard: the Backstage plugin docs are GENERATED from the pinned commit of
 * `enyineer/checkstack-backstage` (scripts/sync-backstage-docs.ts), never
 * committed, and the pin only moves through the sync workflow.
 *
 * Fails when the generated destination is not gitignored, when any file under
 * it is tracked, when the lock file fails its schema, or when a workflow other
 * than `sync-backstage-docs.yml` writes the lock file.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  DESTINATION_SLUG,
  LOCK_FILE,
  parseLock,
} from "./sync-backstage-docs.logic.ts";

const ROOT = path.resolve(import.meta.dir, "..");
const DESTINATION = `docs/src/content/docs/${DESTINATION_SLUG}`;
const SYNC_WORKFLOW = "sync-backstage-docs.yml";

function git({ args }: { args: string[] }) {
  return Bun.spawnSync({ cmd: ["git", ...args], cwd: ROOT, stdout: "pipe", stderr: "pipe" });
}

describe("Backstage plugin docs sync", () => {
  it("gitignores the generated destination folder", () => {
    // `git check-ignore` exits 0 when the path is ignored.
    const probe = git({ args: ["check-ignore", "-q", `${DESTINATION}/index.md`] });
    expect(probe.exitCode).toBe(0);
  });

  it("tracks no file under the generated destination folder", () => {
    const tracked = git({ args: ["ls-files", "--", DESTINATION] }).stdout.toString().trim();
    expect(tracked).toBe("");
  });

  it("keeps a lock file that passes its schema", () => {
    expect(() => parseLock({ raw: readFileSync(path.join(ROOT, LOCK_FILE), "utf8") })).not.toThrow();
  });

  it("lets only the sync workflow write the lock file", () => {
    const dir = path.join(ROOT, ".github/workflows");
    const offenders: string[] = [];
    for (const name of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
      if (name === SYNC_WORKFLOW) continue;
      const source = readFileSync(path.join(dir, name), "utf8");
      if (source.includes("backstage-docs.lock.json")) offenders.push(name);
    }
    expect(offenders).toEqual([]);
  });
});
