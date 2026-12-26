/**
 * Guard: every published image that runs as a non-root user has a data
 * directory that user can write to. Without one the script package store falls
 * back to `.data` in the root-owned app folder, and every script with an npm
 * package fails with EACCES. The satellite images shipped like that.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dir, "..");

/** Why the image's non-root user cannot write a data directory, if so. */
function dataDirProblem({ dockerfile }: { dockerfile: string }): string | undefined {
  const lastStage = dockerfile.slice(dockerfile.lastIndexOf("\nFROM "));
  const user = /^USER (\d+):/m.exec(lastStage)?.[1];
  if (user === undefined) return;
  const dataDir = /^ENV CHECKSTACK_DATA_DIR=(\S+)/m.exec(lastStage)?.[1];
  if (dataDir === undefined) return "CHECKSTACK_DATA_DIR is not set";
  const owned = [...lastStage.matchAll(/chown -R (\d+):\d+ ([^&|;\n]+)/g)].some(
    ([, owner, dirs]) => owner === user && (dirs ?? "").trim().split(/\s+/).includes(dataDir),
  );
  return owned ? undefined : `${dataDir} does not belong to ${user}`;
}

describe("data directory of the images", () => {
  const files = readdirSync(ROOT).filter((name) => /^Dockerfile(\.|$)/.test(name));

  it("covers all four images", () => {
    expect(files.toSorted()).toEqual([
      "Dockerfile",
      "Dockerfile.browser",
      "Dockerfile.satellite",
      "Dockerfile.satellite.browser",
    ]);
  });

  for (const file of files) {
    it(`${file}: the non-root user can write its data directory`, () => {
      expect(dataDirProblem({ dockerfile: readFileSync(path.join(ROOT, file), "utf8") })).toBeUndefined();
    });
  }

  it("notices a missing variable and a directory nobody owns", () => {
    expect(dataDirProblem({ dockerfile: "\nFROM a\nUSER 65532:65532\n" })).toContain("not set");
    expect(
      dataDirProblem({ dockerfile: "\nFROM a\nENV CHECKSTACK_DATA_DIR=/app/data\nUSER 65532:65532\n" }),
    ).toContain("does not belong");
  });
});
