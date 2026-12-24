/**
 * Guard (GH-21): a value that is shown once (a token, a secret, a wall link)
 * is shown by `ShownOnceDialog` from `@checkstack/ui`, which brings the title,
 * the one warning, the button and the question before the value is lost. No
 * page writes "it will not be shown again" itself or passes `shownOnce` to
 * `CopyableValue`.
 *
 * `REMAINING` names the files that still do. It may only shrink: a new file
 * fails, and a listed file that was moved fails until its line is deleted.
 * When it is empty, delete it together with `shownOnce` and `warningMessage`
 * of `CopyableValue`.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");

const REMAINING = [
  // W2-O: people, teams, roles, tokens
  "core/auth-frontend/src/components/ApplicationsTab.tsx",
  "core/auth-frontend/src/components/api-tokens/ApiTokensPage.tsx",
  // W2-G: logs, metrics and traces
  "core/telemetry-frontend/src/components/PushSecretPanel.tsx",
  "core/telemetry-frontend/src/components/WebhookSecretPanel.tsx",
];

/** "never shown again" under an input (it is stored, not revealed) is fine. */
const OWN_WORDING =
  /\bshownOnce\b|\bbe shown (?:again|once)\b|\bonly be shown once\b|\bonly time the \w+ is shown\b|\bnot see (?:it|this) again\b/;

const flat = ({ text }: { text: string }) => text.replaceAll(/\s+/g, " ");

describe("shown-once values use ShownOnceDialog", () => {
  it("finds no page with its own shown-once warning beyond the remaining ones", () => {
    const offenders = [
      ...new Glob("{core,plugins}/*/src/**/*.tsx").scanSync({ cwd: ROOT }),
    ]
      .filter((file) => !file.startsWith("core/ui/") && !/\.(test|stories)\.tsx$/.test(file))
      .filter((file) => OWN_WORDING.test(flat({ text: readFileSync(path.join(ROOT, file), "utf8") })));
    expect(offenders.toSorted()).toEqual(REMAINING.toSorted());
  });

  it("finds no text to copy with a placeholder to fill in (GH-2)", () => {
    // A pasted "<your-core-url>" is a redirect to the shell. Fill the value in,
    // or ask for it in a field next to the command.
    const offenders = [
      ...new Glob("{core,plugins}/*-frontend/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT }),
    ]
      .filter((file) => !/\.test\.tsx?$/.test(file))
      .filter((file) => /<your-[\w-]+>/i.test(readFileSync(path.join(ROOT, file), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("recognizes the pattern", () => {
    expect(OWN_WORDING.test("The token will not be shown again.")).toBe(true);
    expect(OWN_WORDING.test('<CopyableValue shownOnce value="x" />')).toBe(true);
    expect(OWN_WORDING.test("Stored encrypted and never shown again.")).toBe(false);
  });
});
