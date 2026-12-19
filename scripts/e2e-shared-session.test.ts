/**
 * Guard: no E2E spec may sign out of the SHARED admin session.
 *
 * Every spec loads the same admin storage state, i.e. the same session row.
 * Signing out deletes that row, so every spec still running is logged out. It
 * does not fail at once (the signed session cookie cache keeps requests working
 * for a few minutes): a late-starting, unrelated spec then finds the sign-in
 * page, which looks like a flaky test of that spec. A spec that tests sign-out
 * signs in its OWN session in a fresh context (empty storage state) and signs
 * out of that.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const TESTS = path.resolve(import.meta.dir, "../core/e2e/tests");
const SIGN_OUT_ITEM = String.raw`getByRole\("menuitem",\s*\{\s*name:\s*"Sign out"\s*\}\)`;

/** The source of every test that clicks the "Sign out" menu item (from its `test(` to the click). */
export function signOutTests({ source }: { source: string }): string[] {
  const clicks: number[] = [];
  const inline = new RegExp(
    `${SIGN_OUT_ITEM}(?:\\.first\\(\\))?\\s*\\.click\\(`,
    "g",
  );
  for (const match of source.matchAll(inline)) clicks.push(match.index);
  const variables = source.matchAll(
    new RegExp(
      String.raw`const\s+(\w+)\s*=\s*[\w.]*\s*${SIGN_OUT_ITEM}\s*;`,
      "g",
    ),
  );
  for (const variable of variables) {
    for (const match of source.matchAll(
      new RegExp(String.raw`\b${variable[1]}\.click\(`, "g"),
    )) {
      clicks.push(match.index);
    }
  }
  return clicks.map((index) =>
    source.slice(Math.max(0, source.lastIndexOf("test(", index)), index),
  );
}

/** Whether a test runs without the shared session (a fresh context with no cookies). */
export function usesOwnSession({
  testSource,
}: {
  testSource: string;
}): boolean {
  return /storageState:\s*\{\s*cookies:\s*\[\]/.test(testSource);
}

describe("guard: E2E specs never sign out of the shared admin session", () => {
  it("detects a sign-out click, inline or through a variable", () => {
    expect(
      signOutTests({
        source: `test("a", async () => { await menu.getByRole("menuitem", { name: "Sign out" }).click(); });`,
      }),
    ).toHaveLength(1);
    expect(
      signOutTests({
        source: `test("a", async () => {\nconst logout = page.getByRole("menuitem", { name: "Sign out" });\nawait logout.click();`,
      }),
    ).toHaveLength(1);
    expect(
      signOutTests({
        source: `await expect(menu.getByRole("menuitem", { name: "Sign out" })).toBeVisible();`,
      }),
    ).toHaveLength(0);
  });

  it("a guest context elsewhere in the file does not excuse the sign-out test", () => {
    const source =
      `test("guest", async ({ browser }) => { await browser.newContext({ storageState: { cookies: [], origins: [] } }); });\n` +
      `test("logout", async ({ page }) => { const out = page.getByRole("menuitem", { name: "Sign out" }); await out.click(); });`;
    const [block] = signOutTests({ source });
    expect(usesOwnSession({ testSource: block ?? "" })).toBe(false);
  });

  const specs = [...new Glob("*.spec.ts").scanSync({ cwd: TESTS })].toSorted();

  it("finds the specs", () => {
    expect(specs.length).toBeGreaterThan(30);
  });

  for (const spec of specs) {
    const source = readFileSync(path.join(TESTS, spec), "utf8");
    for (const testSource of signOutTests({ source })) {
      it(`${spec}: a test that clicks Sign out uses its own session`, () => {
        expect(
          usesOwnSession({ testSource }),
          `${spec} clicks "Sign out" in the shared admin session: sign in a fresh context ` +
            "(storageState: { cookies: [], origins: [] }) and sign out of that one.",
        ).toBe(true);
      });
    }
  }
});
