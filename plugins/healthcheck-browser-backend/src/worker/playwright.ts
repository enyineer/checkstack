/**
 * Loads Playwright from the paths the host resolved (`CHECKSTACK_PLAYWRIGHT_*`),
 * because the sandbox mounts the packages at their real locations and the worker
 * directory has no `node_modules` above it to resolve a bare name against.
 */

type PlaywrightCore = typeof import("playwright-core");
type PlaywrightTest = typeof import("playwright/test");

export interface LoadedPlaywright {
  chromium: PlaywrightCore["chromium"];
  expect: PlaywrightTest["expect"];
}

export async function loadPlaywright(): Promise<LoadedPlaywright> {
  const corePath = process.env.CHECKSTACK_PLAYWRIGHT_CORE ?? "playwright-core";
  const testPath = process.env.CHECKSTACK_PLAYWRIGHT_TEST ?? "playwright/test";
  const core: PlaywrightCore = await import(corePath);
  const test: PlaywrightTest = await import(testPath);
  return { chromium: core.chromium, expect: test.expect };
}
