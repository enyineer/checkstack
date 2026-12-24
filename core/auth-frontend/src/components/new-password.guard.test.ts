import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * The pages before the app were written one by one, each with its own password
 * rules and its own card. These keep them on the shared pieces.
 */
const root = path.resolve(import.meta.dir, "../../../..");
const sources = ["core/*-frontend/src/**/*.{ts,tsx}", "plugins/*-frontend/src/**/*.{ts,tsx}"]
  .flatMap((glob) => [...new Glob(glob).scanSync(root)])
  .filter((file) => !/\.test\.tsx?$/.test(file))
  .map((file) => ({ file, text: readFileSync(path.join(root, file), "utf8") }));

const filesWith = (pattern: RegExp) =>
  sources.filter(({ text }) => pattern.test(text)).map(({ file }) => path.basename(file));

describe("one way to choose a new password (AI-45)", () => {
  it("only the logic of NewPasswordFields reads the password rules", () => {
    expect(filesWith(/\b(?:passwordSchema|evaluatePasswordCriteria|PASSWORD_CRITERIA)\b/)).toEqual([
      "new-password.logic.ts",
    ]);
  });

  it("every form with a new password marks missing rules on each attempt", () => {
    const forms = sources.filter(({ text }) => /=\s*useNewPassword\(/.test(text));
    expect(forms.length).toBeGreaterThan(4);
    expect(
      forms.filter(({ text }) => !/onSubmitCapture=\{\w+\.attempt\}/.test(text)).map(({ file }) => file),
    ).toEqual([]);
  });

  it("no page writes the rules down again", () => {
    expect(filesWith(/at least 8 characters|(?:one|an) uppercase/i)).toEqual([]);
  });
});

describe("one card before the app", () => {
  it("only AuthLandingCard centers a card on the screen", () => {
    expect(
      sources
        .filter(({ file, text }) => file.startsWith("core/auth-frontend/") && text.includes("min-h-[80dvh]"))
        .map(({ file }) => path.basename(file)),
    ).toEqual(["AuthLandingCard.tsx"]);
  });
});
