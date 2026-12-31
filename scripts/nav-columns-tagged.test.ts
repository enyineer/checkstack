/**
 * Guard: every `<aside` / `<nav` in the frontend packages carries
 * `data-nav-column` (a persistent navigation column, counted by the nav-depth
 * E2E spec) or `data-nav-ok` (not a column, with the reason). See
 * `nav-columns-tagged.logic.ts`.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { findUntaggedNavElements } from "./nav-columns-tagged.logic";

const ROOT = path.resolve(import.meta.dir, "..");

describe("navigation containers are tagged", () => {
  it("finds no untagged <aside> or <nav> in frontend source", () => {
    const offenders = [
      ...new Glob("{core,plugins}/*/src/**/*.tsx").scanSync({ cwd: ROOT }),
    ]
      .filter((file) => !/\.(?:test|stories)\.tsx$/.test(file))
      .flatMap((file) =>
        findUntaggedNavElements({
          source: readFileSync(path.join(ROOT, file), "utf8"),
        }).map((element) => `${file}:${element.line} <${element.tag}>`),
      );
    expect(offenders).toEqual([]);
  });
});
