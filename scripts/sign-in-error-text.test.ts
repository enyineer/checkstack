import { expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dirname, "..");

/** Every `redirectToAuthError({ ... })` call with its whole argument. */
function redirectCalls(source: string): string[] {
  return source
    .split("redirectToAuthError(")
    .slice(1)
    .map((rest) => rest.slice(0, rest.indexOf(";")));
}

it("no sign-in method shows a raw error on the sign-in error page", () => {
  // Regression: LDAP and SAML showed connection and library errors, which can
  // name internal hosts. `signInErrorMessage` lets only meant texts through.
  const bad: string[] = [];
  let calls = 0;
  for (const file of new Glob("{core,plugins}/*auth*/src/**/*.ts").scanSync({ cwd: ROOT })) {
    if (file.includes(".test.")) continue;
    for (const call of redirectCalls(readFileSync(path.join(ROOT, file), "utf8"))) {
      calls += 1;
      if (/extractErrorMessage|error\.message|String\(error|\{ message: message|\{ message \}/.test(call)) {
        bad.push(`${file}: ${call}`);
      }
    }
  }
  expect(calls).toBeGreaterThan(10);
  expect(bad).toEqual([]);
});
