import {
  test,
  expect,
  findDuplicateActions,
  type DuplicateAction,
} from "@checkstack/test-utils-frontend/playwright";

/**
 * Empty-state list pages offer each action ONCE.
 *
 * On a pristine DB every list below is empty, so its empty state carries the
 * "create" call to action. The page header must not repeat it: within every
 * landmark (main, section, tr, li, dialog) no two links/buttons may share an
 * accessible name OR an href (`findDuplicateActions`, the same function the
 * unit tests run, serialised into the page, scoped to the page's `<main>`: the
 * shell's own navigation is not the page). Runs in the `empty-state` project
 * (pristine DB) at a phone and a desktop width.
 */

const LIST_ROUTES: ReadonlyArray<{ route: string; heading: string }> = [
  { route: "/incidents", heading: "Incidents" },
  { route: "/maintenance", heading: "Maintenance" },
  { route: "/systems", heading: "Systems" },
  { route: "/systems/groups", heading: "Groups" },
  { route: "/systems/environments", heading: "Environments" },
  { route: "/automations", heading: "Automations" },
  { route: "/dashboards", heading: "Dashboards" },
  { route: "/slos", heading: "SLOs" },
  // Settings pages: their create action is `SettingsPageLayout`'s structural
  // `createAction`. (Installed plugins is never empty - bundled plugins always
  // list - so its guard is the unit test.)
  { route: "/settings/announcements", heading: "Announcements" },
  { route: "/settings/satellites", heading: "Satellites" },
  { route: "/settings/telemetry", heading: "Telemetry" },
  {
    route: "/settings/integrations/provider/integration-jira.jira",
    heading: "Jira connections",
  },
];

const WIDTHS = [375, 1440] as const;

for (const width of WIDTHS) {
  test.describe(`no duplicate actions at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const { route, heading } of LIST_ROUTES) {
      test(`${route}`, async ({ page }) => {
        await page.goto(route, { waitUntil: "domcontentloaded" });
        await expect(
          page.getByRole("heading", { name: heading }).first(),
        ).toBeVisible({ timeout: 30_000 });
        // Let the list read settle (empty state or table) before judging.
        await page.waitForLoadState("networkidle");
        const duplicates = (await page.evaluate(
          `(${findDuplicateActions.toString()})(document.querySelector("main") ?? document.body)`,
        )) as DuplicateAction[];
        expect(duplicates).toEqual([]);
      });
    }
  });
}
