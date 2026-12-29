import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  COMMIT_TOGETHER_FILE,
  groupByCommit,
  readCommitTogether,
  resolveCommitTogether,
} from "./commit-together";
import { runPluginMigrations } from "./run-plugin-migrations";

const files = [
  { tag: "0000_a", when: 10 },
  { tag: "0001_b", when: 20 },
  { tag: "0002_c", when: 30 },
  { tag: "0003_d", when: 40 },
];
const range = (from: string, to: string) => ({ from, to, reason: "Because." });
const resolve = (...ranges: unknown[]) =>
  resolveCommitTogether({ declaration: { ranges }, files });

describe("resolveCommitTogether", () => {
  it("takes both ends and everything between them", () => {
    expect(resolve(range("0001_b", "0003_d"))).toEqual([new Set([20, 30, 40])]);
  });

  it("rejects a tag that is not in the journal", () => {
    expect(() => resolve(range("0001_b", "0009_x"))).toThrow(
      'commit-together.json: there is no migration "0009_x" in the journal.',
    );
  });

  it("rejects ends in the wrong order, and a range of one", () => {
    expect(() => resolve(range("0002_c", "0001_b"))).toThrow(
      '"0002_c" must come before "0001_b"',
    );
    expect(() => resolve(range("0001_b", "0001_b"))).toThrow("must come before");
  });

  it("rejects overlapping ranges", () => {
    expect(() =>
      resolve(range("0000_a", "0001_b"), range("0001_b", "0002_c")),
    ).toThrow('"0001_b" is in more than one range');
  });

  it("rejects a missing reason and an unknown key", () => {
    expect(() => resolve({ from: "0000_a", to: "0001_b" })).toThrow("reason");
    expect(() =>
      resolveCommitTogether({ declaration: { range: [] }, files }),
    ).toThrow(COMMIT_TOGETHER_FILE);
  });
});

describe("groupByCommit", () => {
  const pending = (...times: number[]) =>
    times.map((folderMillis) => ({ folderMillis }));
  const times = (groups: { folderMillis: number }[][]) =>
    groups.map((group) => group.map((entry) => entry.folderMillis));

  it("commits everything one by one without a range", () => {
    expect(
      times(groupByCommit({ pending: pending(10, 20, 30), ranges: [] })),
    ).toEqual([[10], [20], [30]]);
  });

  it("keeps a range together, and neighbouring ranges apart", () => {
    const ranges = [new Set([20, 30]), new Set([40, 50])];
    expect(
      times(
        groupByCommit({ pending: pending(10, 20, 30, 40, 50, 60), ranges }),
      ),
    ).toEqual([[10], [20, 30], [40, 50], [60]]);
  });

  it("keeps the rest of a partly applied range together", () => {
    expect(
      times(
        groupByCommit({
          pending: pending(30, 40, 50),
          ranges: [new Set([20, 30, 40])],
        }),
      ),
    ).toEqual([[30, 40], [50]]);
  });
});

describe("a declaration in a migrations folder", () => {
  const folders: string[] = [];
  afterEach(() => {
    for (const dir of folders.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  function folderWith(declaration: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "commit-together-"));
    folders.push(dir);
    fs.writeFileSync(path.join(dir, COMMIT_TOGETHER_FILE), declaration);
    return dir;
  }

  it("names the file when it is not JSON", () => {
    expect(() =>
      readCommitTogether({ migrationsFolder: folderWith("{") }),
    ).toThrow(COMMIT_TOGETHER_FILE);
  });

  it("stops the start before the database is touched", async () => {
    let connected = false;
    await expect(
      runPluginMigrations({
        pool: {
          connect: async () => {
            connected = true;
            throw new Error("not reached");
          },
        },
        migrationsFolder: folderWith(
          JSON.stringify({ ranges: [range("0000_a", "0001_b")] }),
        ),
        migrationsSchema: "plugin_x",
      }),
    ).rejects.toThrow('there is no migration "0000_a"');
    expect(connected).toBe(false);
  });

  it("is valid in every package of this repository", () => {
    const root = path.resolve(import.meta.dir, "../../../..");
    const declared = [
      ...new Bun.Glob(
        `{core,plugins}/*/drizzle/${COMMIT_TOGETHER_FILE}`,
      ).scanSync({ cwd: root }),
    ];
    expect(declared).toContain(
      `core/gitops-backend/drizzle/${COMMIT_TOGETHER_FILE}`,
    );
    for (const file of declared) {
      const migrationsFolder = path.dirname(path.join(root, file));
      expect(readCommitTogether({ migrationsFolder }).length).toBeGreaterThan(0);
    }
  });
});
