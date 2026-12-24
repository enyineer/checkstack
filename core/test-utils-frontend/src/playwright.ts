/**
 * @checkstack/test-utils-frontend/playwright
 *
 * Shared Playwright configuration and utilities for E2E testing.
 *
 * ## Quick Setup
 *
 * 1. Add devDependencies: "@checkstack/test-utils-frontend": "workspace:*" and
 *    "@playwright/test" (an optional peer: unit tests never load this file).
 *
 * 2. Create playwright.config.ts in your package:
 *    ```typescript
 *    import { createPlaywrightConfig } from "@checkstack/test-utils-frontend/playwright";
 *    export default createPlaywrightConfig();
 *    ```
 *
 * 3. Create e2e/ directory and add *.e2e.ts tests
 *
 * 4. Run `checkstack-dev` and then: bunx playwright test
 *
 * ## Personas
 *
 * `test` carries a `persona` option (unset by default): when set, the browser
 * context is signed in as that dev persona before the first navigation, through the real
 * dev-auth path (the persona cookie of `checkstack-dev`). Switch mid-test with
 * `asPersona`, and assert who can open which page with `expectRoutePersonas`.
 */

import {
  defineConfig,
  devices,
  test as baseTest,
  type BrowserContext,
  type Locator,
  type Page,
  type PlaywrightTestConfig,
} from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describeIdLeaks, findIdLeaks, type IdLeak } from "./id-leak";
import { shippedPluginIds } from "./plugin-ids";
import {
  DEV_PERSONAS,
  devPersonaSchema,
  resolveRoute,
  type DevPersona,
  type RouteDefinition,
} from "@checkstack/common";
import { DEV_PERSONA_COOKIE } from "@checkstack/common/host";

export interface PlaywrightConfigOptions {
  /** Base URL for tests (default: http://localhost:5173) */
  baseURL?: string;
  /** Test directory relative to package root (default: ./e2e) */
  testDir?: string;
  /** Whether to start the dev server (default: false - assumes already running) */
  webServer?: {
    command: string;
    url: string;
    timeout?: number;
    reuseExistingServer?: boolean;
  };
  /** Additional config overrides */
  overrides?: Partial<PlaywrightTestConfig>;
}

/**
 * Creates a standardized Playwright configuration for Checkstack plugins.
 *
 * @example
 * ```typescript
 * // playwright.config.ts
 * import { createPlaywrightConfig } from "@checkstack/test-utils-frontend/playwright";
 *
 * export default createPlaywrightConfig({
 *   baseURL: "http://localhost:5173",
 * });
 * ```
 */
export function createPlaywrightConfig(
  options: PlaywrightConfigOptions = {}
): PlaywrightTestConfig {
  const {
    baseURL = "http://localhost:5173",
    testDir = "./e2e",
    webServer,
    overrides = {},
  } = options;

  return defineConfig({
    testDir,
    // `*.e2e.ts` is the scaffold's naming (eslint and the typechecker skip it).
    testMatch: ["**/*.e2e.ts", "**/*.spec.ts"],
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers: process.env.CI ? 1 : undefined,
    reporter: process.env.CI ? "github" : "html",
    use: {
      baseURL,
      trace: "on-first-retry",
      screenshot: "only-on-failure",
    },
    projects: [
      {
        name: "chromium",
        use: { ...devices["Desktop Chrome"] },
      },
    ],
    ...(webServer && { webServer }),
    ...overrides,
  });
}

// ---------------------------------------------------------------------------
// Persona fixtures
// ---------------------------------------------------------------------------

/** The base URL each fixture context was created with (for `asPersona`). */
const contextBaseUrls = new WeakMap<BrowserContext, string>();

/**
 * Sign a browser context in as a dev persona. This is the REAL dev-auth path:
 * the `checkstack_dev_persona` cookie is what the dev server's persona
 * switcher sets, and the backend evaluates it through the ordinary
 * authorization (a real seeded user, role and team grants; `guest` is the real
 * anonymous caller). Nothing is mocked. It needs a dev server
 * (`checkstack-dev`), which refuses dev auth in production.
 *
 * @public An end-to-end test signs in as a persona.
 */
export async function setPersonaCookie({
  context,
  persona,
  baseURL,
}: {
  context: BrowserContext;
  persona: DevPersona;
  baseURL: string | undefined;
}): Promise<void> {
  const parsed = devPersonaSchema.safeParse(persona);
  if (!parsed.success) {
    throw new Error(
      `Unknown persona "${String(persona)}". Use one of: ${DEV_PERSONAS.join(", ")}.`,
    );
  }
  if (!baseURL) {
    throw new Error(
      "Persona fixtures need a baseURL (createPlaywrightConfig sets one) to scope the persona cookie to the dev server.",
    );
  }
  contextBaseUrls.set(context, baseURL);
  await context.addCookies([
    { name: DEV_PERSONA_COOKIE, value: parsed.data, url: baseURL },
  ]);
}

function originOf({ url }: { url: string }): string | undefined {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.origin
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Switch the persona of a page mid-test. Sets the cookie, then reloads the
 * page it is already on (pass `reload: false` to apply it to the next
 * navigation only), so the app re-reads its session and access rules.
 */
export async function asPersona({
  page,
  persona,
  reload = true,
}: {
  page: Page;
  persona: DevPersona;
  reload?: boolean;
}): Promise<void> {
  const context = page.context();
  await setPersonaCookie({
    context,
    persona,
    baseURL: contextBaseUrls.get(context) ?? originOf({ url: page.url() }),
  });
  if (reload && page.url() !== "about:blank") await page.reload();
}

/**
 * `test` with a `persona` option: when set, the context is signed in as that
 * persona before the first navigation. Unset, the context is untouched and
 * the dev server's own persona applies.
 *
 * ```ts
 * import { test, expect } from "@checkstack/test-utils-frontend/playwright";
 *
 * test.describe("as a viewer", () => {
 *   test.use({ persona: "viewer" });
 *   test("cannot create", async ({ page }) => {
 *     await page.goto("/stations");
 *     await expect(page.getByRole("button", { name: "New station" })).toHaveCount(0);
 *   });
 * });
 * ```
 */
export const test = baseTest.extend<{
  persona: DevPersona | undefined;
  idLeakGuard: boolean;
  idLeakScan: void;
}>({
  // No persona by default: the context is left as it is, so the dev server's
  // own persona (`checkstack-dev --as`, admin unless set) applies, and a suite
  // that signs in for real (the platform's e2e against a production build) is
  // not touched. Opt in per describe block with `test.use({ persona })`.
  persona: [undefined, { option: true }],
  // Opt a spec out with `test.use({ idLeakGuard: false })` ONLY when the page
  // under test must show raw ids (and say why next to it).
  idLeakGuard: [true, { option: true }],
  // After every test, scan each open page's visible text for raw ids (UUIDs)
  // and fail the test when one shows. See `id-leak.ts`.
  idLeakScan: [
    async ({ context, idLeakGuard }, provide, testInfo) => {
      await provide();
      if (!idLeakGuard || testInfo.status !== testInfo.expectedStatus) return;
      const leaks: IdLeak[] = [];
      const pluginIds = shippedPluginIds({
        root: path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", ".."),
      });
      for (const page of context.pages()) {
        try {
          leaks.push(...(await findIdLeaks({ page, pluginIds })));
        } catch {
          // A page that navigated or closed mid-scan has nothing left to check.
        }
      }
      if (leaks.length > 0) throw new Error(describeIdLeaks({ leaks }));
    },
    { auto: true },
  ],
  // Playwright's fixture callback is named `provide` (not `use`) so the
  // react-hooks lint rule does not mistake it for a React hook.
  context: async ({ context, persona, baseURL }, provide) => {
    // Remembered without a persona too: `asPersona` and `expectRoutePersonas`
    // may run before the page opened anything.
    if (baseURL) contextBaseUrls.set(context, baseURL);
    if (persona) await setPersonaCookie({ context, persona, baseURL });
    await provide(context);
  },
});

export { expect } from "@playwright/test";
export type { Page, Locator, BrowserContext } from "@playwright/test";
export {
  findIdLeaks,
  findUuids,
  type IdLeak,
} from "./id-leak";
export { findDuplicateActions, type DuplicateAction } from "./duplicate-actions";
export { DEV_PERSONAS, type DevPersona } from "@checkstack/common";

/**
 * Make a `test.beforeAll` seed run once per worker process.
 *
 * Under `fullyParallel` Playwright re-runs `beforeAll` every time a worker picks
 * up another test of the same describe, but the spec module (and its module
 * level unique suffix) is evaluated once per process. A seed that creates
 * entities under that suffix then hits "already exists" (HTTP 409) on its second
 * run in the same worker. Pass the seed through the function this returns and it
 * runs once; a failed seed is not remembered, so a retry may seed again.
 *
 * ```ts
 * import { seedOncePerWorker, test } from "@checkstack/test-utils-frontend/playwright";
 *
 * const seedOnce = seedOncePerWorker();
 * test.beforeAll(async ({ request }) => {
 *   await seedOnce(async () => {
 *     await request.post("/rest/stations/createStation", { data: { name: "Zugspitze" } });
 *   });
 * });
 * ```
 *
 * (Playwright insists on a destructured fixture argument, so the guard wraps the
 * seed rather than the hook.)
 */
export function seedOncePerWorker(): (
  seed: () => Promise<void>,
) => Promise<void> {
  let seeded: Promise<void> | undefined;
  return (seed) => {
    seeded ??= seed().catch((error: unknown) => {
      seeded = undefined;
      throw error;
    });
    return seeded;
  };
}

// ---------------------------------------------------------------------------
// Route visibility per persona
// ---------------------------------------------------------------------------

/** What a persona saw when it opened a route. */
type RouteOutcome = "visible" | "forbidden";

/** One route to visit. */
export interface PersonaRoute {
  /** The route definition from the plugin's `*-common` routes. */
  route: RouteDefinition;
  /** Values for the route's `:params`. */
  params?: Record<string, string>;
  /**
   * What proves the page rendered for a persona that may open it (for example
   * `(page) => page.getByRole("heading", { name: "Items" })`). Without it the
   * page counts as visible once the network is idle and the app showed no
   * access-denied page and did not redirect.
   */
  ready?: (page: Page) => Locator;
}

/** Who may open a route (same shape as the unit-test `GateMatrixAudience`). */
export type RouteAudience =
  | readonly DevPersona[]
  | "everyone"
  | "signed-in"
  | "nobody";

function audienceOf({ audience }: { audience: RouteAudience }): DevPersona[] {
  if (audience === "everyone") return [...DEV_PERSONAS];
  if (audience === "signed-in") {
    return DEV_PERSONAS.filter((persona) => persona !== "guest");
  }
  if (audience === "nobody") return [];
  return DEV_PERSONAS.filter((persona) => audience.includes(persona));
}

/**
 * Open a route as the page's current persona and classify the result:
 * `forbidden` when the app shows its access-denied page or redirects away from
 * the route, `visible` otherwise (or once `ready` is shown).
 */
async function observeRoute({
  page,
  path,
  ready,
  timeoutMs = 15_000,
}: {
  page: Page;
  path: string;
  ready?: Locator;
  timeoutMs?: number;
}): Promise<RouteOutcome> {
  await page.goto(path);
  const targetPath = new URL(path, "http://checkstack.invalid").pathname;
  const denied = page.getByText("Access denied", { exact: true });
  const moved = () => new URL(page.url()).pathname !== targetPath;

  if (!ready) {
    await page.waitForLoadState("networkidle");
    // The route guard renders once the access facts have loaded; give it a beat.
    await page.waitForTimeout(250);
    return moved() || (await denied.count()) > 0 ? "forbidden" : "visible";
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (moved() || (await denied.count()) > 0) return "forbidden";
    // The access-denied page carries the page's own title, so `ready` can match
    // it when it appears between the check above and this one: look again.
    if (await ready.first().isVisible()) {
      return moved() || (await denied.count()) > 0 ? "forbidden" : "visible";
    }
    await page.waitForTimeout(100);
  }
  return "forbidden";
}

/**
 * Visit each route as each persona and assert who can see it: `expected` maps
 * a route id to its audience, the same object `expectGateMatrix` pins in a unit
 * test, so the unit-level gate verdict and the browser agree. Every difference
 * is reported in one error.
 *
 * ```ts
 * import { expectRoutePersonas, test } from "@checkstack/test-utils-frontend/playwright";
 * import { myRoutes } from "../src/common";
 *
 * test("who can open which page", async ({ page }) => {
 *   await expectRoutePersonas({
 *     page,
 *     routes: [{ route: myRoutes.routes.home }],
 *     expected: { [myRoutes.routes.home.id]: ["admin", "editor", "viewer"] },
 *   });
 * });
 * ```
 */
export async function expectRoutePersonas({
  page,
  routes,
  expected,
  personas = DEV_PERSONAS,
  timeoutMs,
}: {
  page: Page;
  routes: readonly PersonaRoute[];
  expected: Readonly<Record<string, RouteAudience>>;
  personas?: readonly DevPersona[];
  timeoutMs?: number;
}): Promise<void> {
  const problems: string[] = [];
  for (const entry of routes) {
    const audience = expected[entry.route.id];
    if (audience === undefined) {
      throw new Error(
        `expectRoutePersonas: no expected audience for route ${entry.route.id}.`,
      );
    }
    const allowed = new Set(audienceOf({ audience }));
    const path = resolveRoute(
      entry.route as RouteDefinition<never>,
      (entry.params ?? {}) as never,
    );
    for (const persona of personas) {
      await asPersona({ page, persona, reload: false });
      const outcome = await observeRoute({
        page,
        path,
        ready: entry.ready?.(page),
        timeoutMs,
      });
      const want: RouteOutcome = allowed.has(persona) ? "visible" : "forbidden";
      if (outcome !== want) {
        problems.push(
          `${entry.route.id} (${path}): ${persona} saw it ${outcome === "visible" ? "visible" : "forbidden (access denied or redirected)"}, expected ${want}`,
        );
      }
    }
  }
  if (problems.length > 0) {
    throw new Error(
      `Route visibility mismatch (${problems.length}):\n${problems
        .map((problem) => `  - ${problem}`)
        .join("\n")}`,
    );
  }
}
