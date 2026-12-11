/**
 * Route-id stability across the Gate / settings-synthesis refactor.
 *
 * Route ids are PERSISTED (findability counters, starred pages naming a route
 * id), paths and legacy paths are public URLs, and tour anchors name nav
 * entries. `scripts/fixtures/route-baseline.json` is every route of the tree
 * as it was BEFORE the refactor (generated at 53b0d8af7 with the old code).
 * This test fails when the new tree differs: a missing or renamed id, a
 * changed path, a lost legacy path, a different chrome or a listed entry that
 * is no longer listed (or vice versa). Routes may be ADDED only if they are
 * named in ADDED_ROUTES below, with the reason.
 */
import { describe, expect, it } from "bun:test";
import { isNodePlacement } from "../core/common/src/index.ts";
import {
  resolveAppRoute,
  resolvePluginRoutes,
  type AppRoute,
} from "../core/frontend-api/src/index.ts";
import { loadFrontendPlugins } from "./lib/load-frontend-plugins.ts";

interface BaselineRoute {
  id: string;
  path: string;
  legacy: string[];
  chrome: string;
  listed: boolean;
}

/** New routes the refactor adds: every settings page gets a `:section` deep-link route. */
const SECTION_ROUTE =
  "The synthesized /settings/<page>/:section route of a settings page that had none before (deep link to one section).";

/** A settings page added after the refactor: its page route and `:section` route. */
const NEW_SETTINGS_PAGE =
  "A settings page added after the refactor (synthesized from its descriptor).";

export const ADDED_ROUTES: Readonly<Record<string, string>> = {
  "announcement.manageSection": SECTION_ROUTE,
  "auth.apiTokensSection": SECTION_ROUTE,
  // "This wasn't me" linked from an account-linking code message.
  "auth.linkRequestNotMe":
    "A new page: block a sign-in that asked to connect to your account (/auth/link-requests/:requestId/not-me).",
  // An automation's Artifacts tab (the records its steps produced).
  "automation.artifacts": "A new page added after the refactor: an automation's Artifacts tab.",
  // Settings > Organization > Automations (run retention).
  "automation.settings": NEW_SETTINGS_PAGE,
  "automation.settingsSection": NEW_SETTINGS_PAGE,
  // Settings > Platform > Health checks: the platform notification defaults,
  // formerly the health checks index's Configure tab (`?tab=configure`).
  "healthcheck.healthChecks": NEW_SETTINGS_PAGE,
  "healthcheck.healthChecksSection": NEW_SETTINGS_PAGE,
  "pluginmanager.installedSection": SECTION_ROUTE,
  // The problems platform: the list, the permalink every problem notification
  // links to, and Settings > Platform > Problems (retention).
  "problems.detail": "A new page: the problem permalink (/problems/:problemId).",
  "problems.list": "A new page: every problem the caller can read (/problems).",
  "problems.problems": NEW_SETTINGS_PAGE,
  "problems.problemsSection": NEW_SETTINGS_PAGE,
  "satellite.listSection": SECTION_ROUTE,
  "triage.wallLinksSection": SECTION_ROUTE,
  "usage-reporting.settingsSection": SECTION_ROUTE,
};

const baseline = (await Bun.file(
  new URL("./fixtures/route-baseline.json", import.meta.url),
).json()) as { routes: BaselineRoute[] };

const { plugins, errors } = await loadFrontendPlugins();
const current = new Map<string, AppRoute>();
for (const plugin of plugins) {
  for (const route of resolvePluginRoutes({ plugin, plugins })) {
    const app = resolveAppRoute(route);
    current.set(app.id, app);
  }
}

describe("route id stability", () => {
  it("loads every frontend plugin", () => {
    expect(errors).toEqual([]);
  });

  it.each(baseline.routes.map((route) => [route.id, route] as const))(
    "%s keeps its id, path, legacy paths, chrome and listing",
    (_id, expected) => {
      const route = current.get(expected.id);
      expect(route).toBeDefined();
      if (route === undefined) return;
      expect(route.fullPath).toBe(expected.path);
      expect([...(route.legacy ?? [])].toSorted()).toEqual(
        [...expected.legacy].toSorted(),
      );
      expect(route.chrome).toBe(expected.chrome);
      expect(isNodePlacement(route.ia) && route.ia.listed !== false).toBe(
        expected.listed,
      );
    },
  );

  it("adds no route that is not named in ADDED_ROUTES", () => {
    const known = new Set(baseline.routes.map((route) => route.id));
    const added = [...current.keys()]
      .filter((id) => !known.has(id))
      .toSorted();
    expect(added).toEqual(Object.keys(ADDED_ROUTES).toSorted());
  });
});
