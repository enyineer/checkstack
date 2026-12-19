import { expect } from "@checkstack/test-utils-frontend/playwright";
import type { Page } from "@playwright/test";

/**
 * Collects hook-order and shell-crash console errors of a page, so a spec can
 * assert none happened (UX re-check N1: a hard load of `/` crashed the shell
 * with "change in the order of Hooks called by HomeRoute").
 */
export function watchShellErrors({ page }: { page: Page }): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (/order of Hooks|more hooks|fewer hooks|shell failed to render/.test(text)) {
      errors.push(text);
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/** The shell's and the route's error boundaries are not showing. */
export async function expectNoErrorBoundary({
  page,
}: {
  page: Page;
}): Promise<void> {
  await expect(
    page.getByText("The app hit an unexpected error", { exact: false }),
  ).toHaveCount(0);
  await expect(
    page.getByText("This page failed to load", { exact: true }),
  ).toHaveCount(0);
}
