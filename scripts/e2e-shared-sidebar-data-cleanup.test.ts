import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Guard: an E2E spec that creates a dashboard must delete it again.
 *
 * Every spec shares ONE backend, and a global dashboard is listed under Home in
 * every user's sidebar. A dashboard that outlives its spec leaks into other
 * specs' locators: `navigation.spec.ts` once resolved two "Home" links (the real
 * root and another spec's "Home wording dashboard") and failed in strict mode,
 * depending only on which worker ran first.
 */
const E2E_TESTS = path.join(import.meta.dir, "../core/e2e/tests");

/** The spec files that create a dashboard but never call deleteDashboard. */
function specsLeakingDashboards({
  sources,
}: {
  sources: ReadonlyMap<string, string>;
}): string[] {
  return [...sources]
    .filter(
      ([, source]) =>
        source.includes("createDashboard") &&
        !source.includes("deleteDashboard"),
    )
    .map(([file]) => file)
    .toSorted();
}

describe("guard: E2E specs clean up the dashboards they create", () => {
  it("flags a spec that creates a dashboard and never deletes it", () => {
    const sources = new Map([
      ["leaky.spec.ts", `await orpc(r, "dashboards", "createDashboard", {});`],
      [
        "tidy.spec.ts",
        `createDashboard(); finally { deleteDashboard({ id }); }`,
      ],
      ["unrelated.spec.ts", `await page.goto("/");`],
    ]);
    expect(specsLeakingDashboards({ sources })).toEqual(["leaky.spec.ts"]);
  });

  it("no spec under core/e2e/tests leaks a dashboard", () => {
    const sources = new Map<string, string>();
    for (const file of new Glob("**/*.ts").scanSync({ cwd: E2E_TESTS })) {
      sources.set(file, readFileSync(path.join(E2E_TESTS, file), "utf8"));
    }
    expect(specsLeakingDashboards({ sources })).toEqual([]);
  });
});
