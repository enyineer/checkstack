/**
 * Guard: a registry build cache must never hand back a stale `apk upgrade`
 * layer. A cached layer once shipped busybox builds with known fixes, which
 * the container scan then flagged. Every `apk upgrade` in a Dockerfile is
 * keyed on the `APK_UPGRADE_DATE` build arg, and every CI image build that
 * reads a build cache passes that arg.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dir, "..");

function dockerfiles(): string[] {
  return readdirSync(ROOT).filter((name) => /^Dockerfile(\..+)?$/.test(name));
}

function workflows(): string[] {
  const dir = path.join(ROOT, ".github", "workflows");
  return readdirSync(dir)
    .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
    .map((name) => path.join(".github", "workflows", name));
}

/** `with:` blocks of docker/build-push-action steps, as raw text. */
function buildPushSteps({ content }: { content: string }): string[] {
  const steps: string[] = [];
  const lines = content.split("\n");
  for (const [index, line] of lines.entries()) {
    if (!/uses:\s*docker\/build-push-action@/.test(line)) continue;
    const indent = line.search(/\S/);
    const block: string[] = [];
    for (const next of lines.slice(index + 1)) {
      if (next.trim() !== "" && next.search(/\S/) < indent) break;
      if (/^\s*-\s+name:/.test(next) && next.search(/\S/) <= indent) break;
      block.push(next);
    }
    steps.push(block.join("\n"));
  }
  return steps;
}

describe("apk upgrade layers are keyed on the build date", () => {
  it("finds the Dockerfiles and the image builds", () => {
    expect(dockerfiles().length).toBeGreaterThan(0);
    const builds = workflows().flatMap((file) =>
      buildPushSteps({ content: readFileSync(path.join(ROOT, file), "utf8") }),
    );
    expect(builds.length).toBeGreaterThan(0);
  });

  it("every apk upgrade follows an ARG APK_UPGRADE_DATE in its stage", () => {
    const violations: string[] = [];
    for (const file of dockerfiles()) {
      const lines = readFileSync(path.join(ROOT, file), "utf8").split("\n");
      let stageHasArg = false;
      for (const [index, line] of lines.entries()) {
        if (/^FROM\s/i.test(line)) stageHasArg = false;
        if (/^ARG\s+APK_UPGRADE_DATE\b/.test(line)) stageHasArg = true;
        if (/apk\s+upgrade/.test(line) && !stageHasArg) {
          violations.push(`${file}:${index + 1} apk upgrade without a preceding ARG APK_UPGRADE_DATE`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("every cached image build passes APK_UPGRADE_DATE", () => {
    const violations: string[] = [];
    for (const file of workflows()) {
      const content = readFileSync(path.join(ROOT, file), "utf8");
      for (const step of buildPushSteps({ content })) {
        if (step.includes("cache-from:") && !step.includes("APK_UPGRADE_DATE=")) {
          violations.push(`${file}: a docker/build-push-action step reads a cache without APK_UPGRADE_DATE`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
