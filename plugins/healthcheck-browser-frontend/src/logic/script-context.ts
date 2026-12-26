/**
 * Type declarations the script step's code editor offers as completions: the
 * four names a script has in scope. They mirror what the browser worker passes
 * to the script (Playwright `page` and `expect`, the variables of earlier
 * steps and the secrets the check lists).
 */
export function scriptTypeDefinitions({
  secretNames,
}: {
  secretNames: readonly string[];
}): string {
  const secretKeys =
    secretNames.length > 0
      ? secretNames.map((name) => `    ${JSON.stringify(name)}: string;`).join("\n")
      : "    [name: string]: string;";
  return `
import type { Page, expect as PlaywrightExpect } from "@playwright/test";

declare global {
  /** The Playwright page of the check. */
  const page: Page;
  /** Playwright's web-first assertions, for example: await expect(page.getByRole("button")).toBeVisible(). */
  const expect: typeof PlaywrightExpect;
  /** Variables of earlier steps: vars.<stepId>.<name>. */
  const vars: Record<string, Record<string, string>>;
  /** The secrets this check lists in "Secrets used by the steps", by their name in the steps. */
  const secrets: {
${secretKeys}
  };
}
export {};
`;
}

/** The starter text shown under the editor. */
export const SCRIPT_HELP =
  "page, expect, vars and secrets are in scope. Return a value to read it in later steps as ${{ steps.<id>.result }}.";
