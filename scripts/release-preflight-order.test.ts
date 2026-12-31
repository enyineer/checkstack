import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { PATHS } from "../core/e2e/upgrade/paths.ts";

/**
 * Nothing irreversible may happen before the images are built AND tested.
 *
 * rc.16 lost its git tag because the images were built only after the tag
 * existed; the normal release published npm before it built any image. Both
 * workflows now call `release-preflight.yml` first. This guard fails when a job
 * that publishes npm, pushes a git tag, tags a release image, creates a GitHub
 * release or deploys the usage worker does not (transitively) `needs:` that
 * preflight job, or when the release candidate is started by a tag push again.
 */

const ROOT = path.join(import.meta.dir, "..");
const PREFLIGHT_FILE = "./.github/workflows/release-preflight.yml";

interface Step {
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}
interface Job {
  needs?: string | string[];
  if?: string;
  environment?: string;
  uses?: string;
  steps?: Step[];
  strategy?: {
    "fail-fast"?: boolean;
    matrix?: { image?: string[]; include?: { image?: string; images?: string; paths?: string }[] };
  };
}
interface Workflow {
  on: Record<string, unknown> | string | string[];
  jobs: Record<string, Job>;
}

function load({ file }: { file: string }): Workflow {
  return parse(readFileSync(path.join(ROOT, ".github", "workflows", file), "utf8")) as Workflow;
}

export function needsOf({ job }: { job: Job }): string[] {
  if (job.needs === undefined) return [];
  return Array.isArray(job.needs) ? job.needs : [job.needs];
}

/** Every job `job` waits for, directly or through other jobs. */
export function transitiveNeeds({
  jobs,
  job,
}: {
  jobs: Record<string, Job>;
  job: string;
}): Set<string> {
  const seen = new Set<string>();
  const queue = [...needsOf({ job: jobs[job] ?? {} })];
  while (queue.length > 0) {
    const next = queue.pop() as string;
    if (seen.has(next)) continue;
    seen.add(next);
    queue.push(...needsOf({ job: jobs[next] ?? {} }));
  }
  return seen;
}

/** What makes a job irreversible, or undefined for a harmless job. */
export function irreversibleKind({ job }: { job: Job }): string | undefined {
  if (job.uses?.includes("deploy-usage-ingest.yml")) return "deploys the usage worker";
  for (const step of job.steps ?? []) {
    const run = step.run ?? "";
    const uses = step.uses ?? "";
    if (/publish-packages\.ts/.test(run) && !/--dry-run/.test(run)) return "publishes npm";
    if (uses.startsWith("changesets/action") && step.with?.["publish"] !== undefined) {
      return "publishes npm and pushes git tags";
    }
    if (/create-git-tag\.sh|git\/refs|git tag\b|git push\b/.test(run)) return "pushes a git tag";
    if (uses.startsWith("./.github/actions/publish-image-tags") || /imagetools create/.test(run)) {
      return "tags a release image";
    }
    if (/gh release create/.test(run) || uses.startsWith("softprops/action-gh-release")) {
      return "creates a GitHub release";
    }
  }
  return undefined;
}

export function violations({ workflow }: { workflow: Workflow }): string[] {
  const preflight = Object.entries(workflow.jobs)
    .filter(([, job]) => job.uses === PREFLIGHT_FILE)
    .map(([name]) => name);
  if (preflight.length !== 1) {
    return [`expected exactly one job calling ${PREFLIGHT_FILE}, found ${preflight.length}`];
  }
  const problems: string[] = [];
  for (const [name, job] of Object.entries(workflow.jobs)) {
    const kind = irreversibleKind({ job });
    if (kind === undefined) continue;
    if (!transitiveNeeds({ jobs: workflow.jobs, job: name }).has(preflight[0] as string)) {
      problems.push(`${name} ${kind} but does not need ${preflight[0]}`);
    }
  }
  return problems;
}

describe("transitiveNeeds", () => {
  const jobs: Record<string, Job> = {
    a: {},
    b: { needs: "a" },
    c: { needs: ["b"] },
    d: { needs: ["c", "a"] },
    e: {},
    cycle1: { needs: "cycle2" },
    cycle2: { needs: "cycle1" },
  };

  it("walks through intermediate jobs", () => {
    expect([...transitiveNeeds({ jobs, job: "d" })].sort()).toEqual(["a", "b", "c"]);
    expect(transitiveNeeds({ jobs, job: "e" }).size).toBe(0);
  });

  it("terminates on a cycle and ignores unknown jobs", () => {
    expect([...transitiveNeeds({ jobs, job: "cycle1" })].sort()).toEqual(["cycle1", "cycle2"]);
    expect(transitiveNeeds({ jobs, job: "missing" }).size).toBe(0);
  });
});

describe("violations", () => {
  const publish: Step = { run: "bun run scripts/publish-packages.ts" };
  it("flags an irreversible job that skips the preflight", () => {
    const workflow: Workflow = {
      on: {},
      jobs: {
        preflight: { uses: PREFLIGHT_FILE },
        npm: { steps: [publish] },
        late: { needs: "preflight", steps: [publish] },
        chain: { needs: "late", steps: [{ run: "gh release create v1" }] },
        harmless: { steps: [{ run: "echo hi" }] },
      },
    };
    expect(violations({ workflow })).toEqual(["npm publishes npm but does not need preflight"]);
  });

  it("requires exactly one preflight call", () => {
    expect(violations({ workflow: { on: {}, jobs: { npm: { steps: [publish] } } } })).toHaveLength(1);
  });

  it("recognizes every irreversible shape", () => {
    expect(irreversibleKind({ job: { steps: [{ run: "gh api repos/x/git/refs -f ref=refs/tags/v1" }] } })).toBe("pushes a git tag");
    expect(irreversibleKind({ job: { steps: [{ run: "scripts/create-git-tag.sh" }] } })).toBe("pushes a git tag");
    expect(irreversibleKind({ job: { steps: [{ uses: "./.github/actions/publish-image-tags" }] } })).toBe("tags a release image");
    expect(irreversibleKind({ job: { steps: [{ uses: "changesets/action@x", with: { publish: "bun run p" } }] } })).toBe("publishes npm and pushes git tags");
    expect(irreversibleKind({ job: { steps: [{ uses: "changesets/action@x", with: { version: "v" } }] } })).toBeUndefined();
    expect(irreversibleKind({ job: { steps: [{ run: "bun run scripts/publish-packages.ts --dry-run" }] } })).toBeUndefined();
    expect(irreversibleKind({ job: { uses: "./.github/workflows/deploy-usage-ingest.yml" } })).toBe("deploys the usage worker");
  });
});

describe("release workflows run the preflight first", () => {
  for (const file of ["release-candidate.yml", "release.yml"]) {
    it(`${file}: every irreversible job needs the preflight`, () => {
      expect(violations({ workflow: load({ file }) })).toEqual([]);
    });
  }

  it("the version job of release.yml stays free of the preflight (the Version Packages PR never waits)", () => {
    const { jobs } = load({ file: "release.yml" });
    expect(transitiveNeeds({ jobs, job: "version" }).size).toBe(0);
  });

  it("release.yml: images, GitHub release and worker follow the approved publish and the tag on the released commit", () => {
    const { jobs } = load({ file: "release.yml" });
    expect(jobs["release"]?.environment).toBe("npm-publish");
    expect(jobs["tag"]?.if).toBe("needs.version.outputs.release == 'true'");
    const step = jobs["tag"]?.steps?.find((s) => s.run?.includes("create-git-tag.sh"));
    expect(step?.env?.["SHA"]).toBe("${{ github.sha }}");
    expect(needsOf({ job: jobs["tag"] ?? {} })).toContain("release");
    for (const name of ["docker-merge", "create-github-release", "deploy-usage-ingest"]) {
      expect(needsOf({ job: jobs[name] ?? {} })).toContain("tag");
    }
    // A status function (or a dispatch exception) in a condition would run a job
    // although the approved job before it was skipped or failed.
    for (const [name, job] of Object.entries(jobs)) {
      expect({ name, bypass: /always|failure|cancelled|workflow_dispatch/.test(job.if ?? "") }).toEqual({
        name,
        bypass: false,
      });
    }
  });

  it("release-candidate.yml is started by hand, never by a tag push", () => {
    const { on } = load({ file: "release-candidate.yml" });
    expect(on).toBeTypeOf("object");
    const triggers = Object.keys(on as Record<string, unknown>);
    expect(triggers).toEqual(["workflow_dispatch"]);
  });

  it("the preflight workflow itself releases nothing", () => {
    const { jobs } = load({ file: "release-preflight.yml" });
    for (const [name, job] of Object.entries(jobs)) {
      expect({ name, kind: irreversibleKind({ job }) }).toEqual({ name, kind: undefined });
    }
  });

  it("the preflight upgrades a filled instance of the last 0.x release, all paths, and a failure stops the release", () => {
    // Nobody who runs Checkstack reads a migration guide, so no release may ship
    // without having upgraded a real old instance.
    const upgrades = Object.values(load({ file: "release-preflight.yml" }).jobs).flatMap((job) =>
      (job.steps ?? []).flatMap((step) =>
        step.run?.includes("core/e2e/upgrade/run.ts") ? [{ job, step, run: step.run }] : [],
      ),
    );
    expect(upgrades).toHaveLength(1);
    const [{ job, step, run }] = upgrades as [(typeof upgrades)[number]];
    // The browser and satellite images are under test as well.
    expect(run).toContain("--to preflight/checkstack:amd64");
    expect(run).toContain("--to-browser preflight/checkstack-browser:amd64");
    expect(run).toContain("--satellite preflight/checkstack-satellite:amd64");
    expect(run).not.toMatch(/--no-browser|\|\| true/);
    // The paths are split over a matrix: together they are all of them, each
    // once, and one that fails does not cancel the others.
    expect(run).toContain('--paths "$UPGRADE_PATHS"');
    expect(step.env?.["UPGRADE_PATHS"]).toBe("${{ matrix.paths }}");
    expect(job.strategy?.["fail-fast"]).toBe(false);
    const entries = job.strategy?.matrix?.include ?? [];
    expect(entries.flatMap((entry) => entry.paths?.split(",") ?? []).sort()).toEqual([...PATHS].sort());
    // Each job pulls the images under test its paths start.
    for (const { paths = "", images = "" } of entries) {
      const chosen = paths.split(",");
      const needed = [
        ...(chosen.some((name) => name !== "candidate-fresh") ? ["checkstack"] : []),
        ...(chosen.includes("candidate-fresh") ? ["checkstack-browser"] : []),
        ...(chosen.includes("new-satellite") ? ["checkstack-satellite"] : []),
      ];
      expect({ paths, images: images.split(" ").sort() }).toEqual({ paths, images: needed.sort() });
    }
    for (const part of [job, step]) {
      expect(Object.keys(part)).not.toContain("continue-on-error");
      expect(Object.keys(part)).not.toContain("if");
    }
  });

  it("the preflight pings with every image", () => {
    const steps = Object.values(load({ file: "release-preflight.yml" }).jobs).flatMap((job) => job.steps ?? []);
    const ping = steps.filter((step) => step.run?.includes("smoke-image.sh ping"));
    expect(ping).toHaveLength(1);
    expect(ping[0]?.run).toContain("checkstack checkstack-satellite checkstack-browser checkstack-satellite-browser");
  });

  it("the jobs that tag images cover every image the preflight builds", () => {
    const built = new Set(
      (load({ file: "release-preflight.yml" }).jobs["build"]?.strategy?.matrix?.include ?? []).flatMap((entry) =>
        entry.image === undefined ? [] : [entry.image],
      ),
    );
    expect(built.size).toBe(4);
    for (const [file, name] of [
      ["release-candidate.yml", "publish-images"],
      ["release.yml", "docker-merge"],
    ] as const) {
      const tagged = new Set(load({ file }).jobs[name]?.strategy?.matrix?.image ?? []);
      expect({ file, tagged: [...tagged].sort() }).toEqual({ file, tagged: [...built].sort() });
    }
  });
});
