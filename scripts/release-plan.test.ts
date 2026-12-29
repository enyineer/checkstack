import { describe, expect, test } from "bun:test";
import path from "node:path";
import {
  highestStableVersion,
  imageTags,
  parseTagLines,
  planRelease,
} from "./release-plan";

const RELEASED = "a".repeat(40);
const LATER = "b".repeat(40);
const OLD = "c".repeat(40);

const unreleased = new Map([["v0.149.0", OLD]]);
const released = new Map([...unreleased, ["v1.0.0", RELEASED]]);

describe("parseTagLines", () => {
  test("reads ls-remote lines and prefers the commit of an annotated tag", () => {
    const text = [
      `${OLD}\trefs/tags/v0.149.0`,
      `${LATER}\trefs/tags/v1.0.0`,
      `${RELEASED}\trefs/tags/v1.0.0^{}`,
      `${OLD}\trefs/heads/main`,
      "",
    ].join("\n");
    expect(parseTagLines({ text })).toEqual(released);
  });
});

describe("highestStableVersion", () => {
  const tags = ["v0.9.0", "v0.10.0", "v1.0.0-rc.20", "@checkstack/common@3.0.0"];
  test("compares numerically and ignores candidates and package tags", () => {
    expect(highestStableVersion({ tags })).toBe("0.10.0");
    expect(highestStableVersion({ tags, below: "0.10.0" })).toBe("0.9.0");
    expect(highestStableVersion({ tags: [] })).toBeUndefined();
  });
});

describe("planRelease on a push to main", () => {
  const push = {
    event: "push",
    ref: "refs/heads/main",
    version: "1.0.0",
    hasChangesets: false,
    unpublished: false,
  };

  test("pending changesets release nothing", () => {
    expect(
      planRelease({ ...push, sha: LATER, tags: released, hasChangesets: true }),
    ).toEqual({ publish: false, release: false });
  });

  test("a version without its tag is released, also when npm already has everything", () => {
    for (const unpublished of [true, false]) {
      expect(
        planRelease({ ...push, sha: RELEASED, tags: unreleased, unpublished }),
      ).toEqual({ publish: true, release: true });
    }
  });

  test("a re-run on the released commit completes the release", () => {
    expect(planRelease({ ...push, sha: RELEASED, tags: released })).toEqual({
      publish: true,
      release: true,
    });
  });

  test("a later commit never writes the released version's images", () => {
    expect(planRelease({ ...push, sha: LATER, tags: released })).toEqual({
      publish: false,
      release: false,
    });
    expect(
      planRelease({ ...push, sha: LATER, tags: released, unpublished: true }),
    ).toEqual({ publish: true, release: false });
  });
});

describe("planRelease on a manual run", () => {
  const manual = {
    event: "workflow_dispatch",
    ref: "refs/heads/main",
    version: "1.0.0",
    hasChangesets: false,
    unpublished: false,
  };

  test("repeats the release on its commit, from main or from its tag", () => {
    for (const ref of ["refs/heads/main", "refs/tags/v1.0.0"]) {
      expect(
        planRelease({ ...manual, ref, sha: RELEASED, tags: released }),
      ).toEqual({ publish: true, release: true });
    }
    expect(
      planRelease({ ...manual, sha: RELEASED, tags: unreleased }),
    ).toEqual({ publish: true, release: true });
  });

  test("refuses unreleased code and names the way to repeat the release", () => {
    const hint = "gh workflow run release.yml --ref v1.0.0";
    expect(() =>
      planRelease({ ...manual, sha: LATER, tags: released }),
    ).toThrow(hint);
    expect(() =>
      planRelease({
        ...manual,
        sha: LATER,
        tags: released,
        hasChangesets: true,
      }),
    ).toThrow(hint);
  });

  test("refuses any other branch or tag, even on the released commit", () => {
    for (const ref of ["refs/heads/feature", "refs/tags/v0.149.0"]) {
      expect(() =>
        planRelease({ ...manual, ref, sha: RELEASED, tags: released }),
      ).toThrow(ref);
    }
  });
});

describe("imageTags", () => {
  test("latest follows only the highest release", () => {
    expect(imageTags({ version: "1.0.0", tags: released })).toEqual([
      "1.0.0",
      "latest",
    ]);
    const newer = new Map([...released, ["v1.0.1", LATER]]);
    expect(imageTags({ version: "1.0.0", tags: newer })).toEqual(["1.0.0"]);
  });
});

describe("the command line", () => {
  const run = async ({ args, stdin }: { args: string[]; stdin: string }) => {
    const proc = Bun.spawn(
      ["bun", path.join(import.meta.dir, "release-plan.ts"), ...args],
      { stdin: new Blob([stdin]), stdout: "pipe", stderr: "pipe" },
    );
    const [out, err] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    return { code: await proc.exited, out, err };
  };
  const plan = [
    "plan",
    ...["--version", "1.0.0", "--sha", RELEASED],
    ...["--ref", "refs/heads/main", "--event", "push"],
    ...["--has-changesets", "false", "--unpublished", "true"],
  ];

  test("prints job outputs", async () => {
    const result = await run({
      args: plan,
      stdin: `${OLD}\trefs/tags/v0.149.0\n`,
    });
    expect(result).toMatchObject({
      code: 0,
      out: "publish=true\nrelease=true\nlatest=true\n",
    });
  });

  test("an empty tag list is a failed read, not an unreleased version", async () => {
    const result = await run({ args: plan, stdin: "" });
    expect(result.code).toBe(1);
    expect(result.err).toContain("::error::No git tags");
  });
});
