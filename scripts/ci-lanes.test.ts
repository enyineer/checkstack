import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { z } from "zod";
import {
  countsFor,
  fingerprint,
  LANES,
  weekOf,
} from "../.github/scripts/ci-lanes.mjs";

const root = path.resolve(import.meta.dir, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const workflow = read(".github/workflows/pr-checks.yml");
const laneNames = Object.keys(LANES);

const line = (file: string, blob = "a") => `100644 blob ${blob}\t${file}`;
const print = (
  lane: string,
  tree: string[],
  { base = "b1", week = "2026-12-28" } = {},
) => fingerprint({ lane, tree, base, week });

describe("lane fingerprints", () => {
  const tree = [
    line("core/ui/src/Button.tsx"),
    line("core/catalog-backend/src/index.ts"),
    line(".changeset/a.md"),
    line("bun.lock"),
  ];
  const changed = (file: string) =>
    tree.map((entry) => (entry.endsWith(`\t${file}`) ? line(file, "z") : entry));

  it("reuses Storybook after a backend or changeset change, not after a UI change", () => {
    const before = print("storybook", tree);
    expect(print("storybook", changed("core/catalog-backend/src/index.ts"))).toBe(before);
    expect(print("storybook", changed(".changeset/a.md"))).toBe(before);
    expect(print("storybook", changed("core/ui/src/Button.tsx"))).not.toBe(before);
    expect(print("storybook", changed("bun.lock"))).not.toBe(before);
  });

  it("notices a removed, added or renamed file", () => {
    const before = print("e2e", tree);
    expect(print("e2e", tree.slice(1))).not.toBe(before);
    expect(print("e2e", [...tree, line("core/new/a.ts")])).not.toBe(before);
    expect(
      print("e2e", [line("core/ui/src/Knob.tsx"), ...tree.slice(1)]),
    ).not.toBe(before);
  });

  it("runs the whole-repository lanes again when anything or the base changes", () => {
    const before = print("test", tree);
    expect(print("test", changed(".changeset/a.md"))).not.toBe(before);
    expect(print("test", tree, { base: "b2" })).not.toBe(before);
    expect(print("storybook", tree, { base: "b2" })).toBe(print("storybook", tree));
  });

  it("expires after the week and never mixes lanes", () => {
    for (const lane of laneNames) {
      expect(print(lane, tree, { week: "2027-01-04" })).not.toBe(print(lane, tree));
    }
    expect(new Set(laneNames.map((lane) => print(lane, tree))).size).toBe(
      laneNames.length,
    );
    expect(weekOf({ now: new Date("2027-01-03T23:59:00Z") })).toBe("2026-12-28");
    expect(weekOf({ now: new Date("2027-01-04T00:00:00Z") })).toBe("2027-01-04");
  });

  it("counts the workflow, the lockfile and unknown folders for every lane", () => {
    for (const lane of laneNames) {
      for (const file of [
        ".github/workflows/pr-checks.yml",
        ".github/scripts/ci-lanes.mjs",
        "bun.lock",
        "package.json",
        "scripts/run-tests.ts",
        "something-new/file.ts",
      ]) {
        expect(countsFor({ lane, file })).toBe(true);
      }
    }
  });
});

describe("what a lane ignores", () => {
  const packageSchema = z.object({
    name: z.string(),
    dependencies: z.record(z.string(), z.string()).default({}),
    devDependencies: z.record(z.string(), z.string()).default({}),
    peerDependencies: z.record(z.string(), z.string()).default({}),
  });
  const packages = new Map(
    [...new Glob("{core,plugins}/*/package.json").scanSync(root)].map((file) => {
      const parsed = packageSchema.parse(JSON.parse(read(file)));
      return [parsed.name, { dir: path.dirname(file), ...parsed }];
    }),
  );
  const dirOf = (file: string) => file.split("/").slice(0, 2).join("/");
  /** Every package the given folders use, directly or through others. */
  const closure = (dirs: Iterable<string>) => {
    const seen = new Set<string>();
    const queue = [...dirs];
    for (let dir = queue.pop(); dir !== undefined; dir = queue.pop()) {
      if (seen.has(dir)) continue;
      seen.add(dir);
      const own = [...packages.values()].find((entry) => entry.dir === dir);
      if (!own) continue;
      const names = Object.keys({
        ...own.dependencies,
        ...own.peerDependencies,
        ...own.devDependencies,
      });
      for (const name of names) {
        const found = packages.get(name);
        if (found) queue.push(found.dir);
      }
    }
    return [...seen];
  };
  const ignored = (lane: string, dirs: string[]) =>
    dirs.filter((dir) => !countsFor({ lane, file: `${dir}/src/index.ts` }));

  it("Storybook uses none of the packages it ignores", () => {
    const stories = [
      ...new Glob("{core,plugins}/*/stories/**/*.stories.{ts,tsx}").scanSync(root),
    ].map((file) => dirOf(file));
    expect(stories.length).toBeGreaterThan(0);
    expect(ignored("storybook", closure(new Set([...stories, "core/ui"])))).toEqual([]);
  });

  it("the protocol tests use none of the packages they ignore", () => {
    const tests = [
      ...new Glob("{core,plugins}/*/src/**/*.it.test.ts").scanSync(root),
    ].filter((file) => /describeIt(Service|InProcess|OptIn)\(/.test(read(file)));
    expect(tests.length).toBeGreaterThan(0);
    expect(
      ignored("protocol_integration", closure(new Set(tests.map((file) => dirOf(file))))),
    ).toEqual([]);
  });
});

describe("the workflow", () => {
  it("looks up, gates and records every lane", () => {
    for (const lane of laneNames) {
      expect(workflow).toContain(`id: green_${lane}\n`);
      expect(workflow).toContain(`key: \${{ steps.keys.outputs.${lane} }}`);
      expect(workflow).toContain(`needs.scope.outputs.${lane} == 'true'`);
      expect(workflow).toContain(`if: needs.${lane}.result == 'success'`);
      expect(workflow).toContain(`fromJSON(needs.scope.outputs.keys).${lane} `);
    }
  });

  it("runs everything when somebody asks for all jobs again", () => {
    const gates = workflow.match(/cache-hit != 'true' \|\| github\.run_attempt > 1/g);
    expect(gates?.length).toBe(laneNames.length);
  });
});
