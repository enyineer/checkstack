import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { parse } from "yaml";

/**
 * The app images build the Astro docs, whose images (svg/png) live in Git LFS.
 * A job that builds such an image from a checkout without LFS objects feeds
 * Astro pointer files and the build fails with NoImageMetadata (the Browser
 * image job did exactly this). Every workflow job that builds a docs-building
 * Dockerfile must pull LFS: `lfs-cache` (preferred) or checkout `lfs: true`.
 */
const DOCS_BUILDING = ["Dockerfile", "Dockerfile.browser"];

interface Step {
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
}

export function buildsDocsImage({ steps }: { steps: Step[] }): boolean {
  return steps.some((step) => {
    if (step.uses?.startsWith("docker/build-push-action")) {
      const file = String(step.with?.file ?? "Dockerfile");
      return DOCS_BUILDING.includes(file);
    }
    if (!step.run) return false;
    return step.run.split(/\n/).some((line) => {
      if (!/\bdocker (buildx )?build\b/.test(line) || /--check\b/.test(line)) return false;
      const file = /-f\s+(\S+)/.exec(line)?.[1] ?? "Dockerfile";
      return DOCS_BUILDING.includes(file);
    });
  });
}

export function pullsLfs({ steps }: { steps: Step[] }): boolean {
  return steps.some(
    (step) =>
      step.uses === "./.github/actions/lfs-cache" ||
      (step.uses?.startsWith("actions/checkout") === true && step.with?.lfs === true) ||
      /\bgit lfs pull\b/.test(step.run ?? ""),
  );
}

describe("CI jobs that build a docs-building image pull Git LFS", () => {
  it("detects the shapes", () => {
    const build = { run: "docker build -f Dockerfile.browser \\\n -t x ." };
    expect(buildsDocsImage({ steps: [build] })).toBe(true);
    expect(buildsDocsImage({ steps: [{ run: "docker build --check -f Dockerfile.browser ." }] })).toBe(false);
    expect(buildsDocsImage({ steps: [{ run: "docker build -f Dockerfile.satellite.browser ." }] })).toBe(false);
    expect(pullsLfs({ steps: [{ uses: "./.github/actions/lfs-cache" }, build] })).toBe(true);
    expect(pullsLfs({ steps: [build] })).toBe(false);
  });

  it("every such job pulls LFS", () => {
    const dir = ".github/workflows";
    const offenders: string[] = [];
    for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
      const doc = parse(readFileSync(`${dir}/${file}`, "utf8")) as {
        jobs?: Record<string, { steps?: Step[] }>;
      };
      for (const [name, job] of Object.entries(doc?.jobs ?? {})) {
        const steps = job.steps ?? [];
        if (buildsDocsImage({ steps }) && !pullsLfs({ steps })) offenders.push(`${file}: ${name}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
