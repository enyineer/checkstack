import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/** Runs create-git-tag.sh against a stub `gh` that answers like the GitHub API. */
const SHA = "a".repeat(40);
const OTHER = "b".repeat(40);
const dir = mkdtempSync(path.join(tmpdir(), "create-git-tag-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const log = path.join(dir, "calls");
writeFileSync(
  path.join(dir, "gh"),
  `#!/usr/bin/env bash
echo "$*" >> "${log}"
case "$2" in
  */git/ref/tags/*)
    if [ -z "$EXISTING" ]; then echo '{"message":"Not Found"}'; exit 1; fi
    echo "$EXISTING" ;;
  */git/refs) exit "$CREATE_EXIT" ;;
esac
`,
);
chmodSync(path.join(dir, "gh"), 0o755);

function run({ existing = "", createExit = 0 }: { existing?: string; createExit?: number }) {
  writeFileSync(log, "");
  const result = Bun.spawnSync(["bash", path.join(import.meta.dir, "create-git-tag.sh")], {
    env: {
      PATH: `${dir}:${process.env["PATH"]}`,
      TAG: "v1.0.0",
      SHA,
      REPO: "o/r",
      EXISTING: existing,
      CREATE_EXIT: String(createExit),
    },
  });
  const created = readFileSync(log, "utf8").split("\n").filter((line) => line.includes("/git/refs "));
  return { code: result.exitCode, out: result.stdout.toString(), created };
}

describe("create-git-tag.sh", () => {
  test("creates a missing tag on exactly the given commit", () => {
    const { code, created } = run({});
    expect(code).toBe(0);
    expect(created).toEqual([`api repos/o/r/git/refs -f ref=refs/tags/v1.0.0 -f sha=${SHA}`]);
  });

  test("accepts the tag on the same commit", () => {
    expect(run({ existing: SHA })).toMatchObject({ code: 0, created: [] });
  });

  test("never moves a tag of another commit", () => {
    const { code, out, created } = run({ existing: OTHER });
    expect({ code, created }).toEqual({ code: 1, created: [] });
    expect(out).toContain(`already exists at ${OTHER}`);
  });

  test("a refused creation fails and says how to finish by hand", () => {
    const { code, out } = run({ createExit: 1 });
    expect(code).toBe(1);
    expect(out).toContain(`git push origin ${SHA}:refs/tags/v1.0.0`);
  });
});
