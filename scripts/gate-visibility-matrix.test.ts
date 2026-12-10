/**
 * Behavioural matrix of the Gate refactor.
 *
 * `scripts/fixtures/gate-visibility-baseline.json` holds, for every route and
 * settings section as they were BEFORE the refactor (generated at 53b0d8af7
 * with the old evaluators: `useRouteAccess`, `isNavEntryVisible`,
 * `evaluateSettingsGate`), the index of every principal that could reach the
 * route (route guard), see its sidebar entry (nav) or see the section.
 * Principals: a guest, a guest holding one rule, a signed-in user, a user
 * holding one global rule, a team member, a team manager, a team grant on one
 * resource type, an admin (`scripts/lib/visibility-principals.ts`).
 *
 * This test evaluates the NEW single gate of each route / section for the same
 * principals and requires the same set. The only allowed differences are the
 * named, intentional tightenings below.
 */
import { describe, expect, it } from "bun:test";
import { evaluateGate } from "../core/common/src/index.ts";
import {
  resolveAppRoute,
  resolvePluginRoutes,
  type AppRoute,
} from "../core/frontend-api/src/index.ts";
import { loadFrontendPlugins } from "./lib/load-frontend-plugins.ts";
import { buildMatrixPrincipals } from "./lib/visibility-principals.ts";

interface Baseline {
  rules: string[];
  types: string[];
  routes: Record<string, { route: number[]; nav?: number[] }>;
  settingsSections: Record<string, number[]>;
}

/**
 * Listed routes whose OLD route guard and OLD sidebar entry disagreed (a page
 * reachable by URL for callers its entry hid). One gate now decides both, and
 * it keeps the SIDEBAR verdict (what a person is shown is what they can open).
 * Each entry names who could open the page by URL before and no longer can.
 */
export const ROUTE_TIGHTENED_TO_NAV: Readonly<Record<string, string>> = {};

/**
 * Routes whose verdict differs from BOTH old verdicts by design, with the
 * reason. Empty means every route matches its old route/nav verdict exactly.
 */
export const INTENTIONAL_CHANGES: Readonly<Record<string, string>> = {};

const baseline = (await Bun.file(
  new URL("./fixtures/gate-visibility-baseline.json", import.meta.url),
).json()) as Baseline;
const principals = buildMatrixPrincipals({
  rules: baseline.rules,
  types: baseline.types,
});

const { plugins } = await loadFrontendPlugins();
const routes = new Map<string, AppRoute>();
for (const plugin of plugins) {
  for (const route of resolvePluginRoutes({ plugin, plugins })) {
    const app = resolveAppRoute(route);
    routes.set(app.id, app);
  }
}

function verdict(route: AppRoute): number[] {
  return principals.flatMap((principal, index) =>
    evaluateGate({ gate: route.gate, principal }) ? [index] : [],
  );
}

function names(indexes: readonly number[]): string[] {
  return indexes.map((index) => principals[index]?.name ?? String(index));
}

function difference({
  actual,
  expected,
}: {
  actual: readonly number[];
  expected: readonly number[];
}): { gained: string[]; lost: string[] } {
  const want = new Set(expected);
  const have = new Set(actual);
  return {
    gained: names(actual.filter((index) => !want.has(index))),
    lost: names(expected.filter((index) => !have.has(index))),
  };
}

describe("route gates keep every principal's verdict", () => {
  const ids = Object.keys(baseline.routes).toSorted();

  it("covers a principal of every kind", () => {
    const kinds = new Set(
      principals.map((principal) => principal.name.split("+")[0]),
    );
    expect([...kinds].toSorted()).toEqual(
      ["admin", "guest", "manager", "member", "team", "user"].toSorted(),
    );
  });

  it.each(ids.map((id) => [id] as const))("%s", (id) => {
    const route = routes.get(id);
    expect(route).toBeDefined();
    if (route === undefined) return;
    const old = baseline.routes[id];
    if (old === undefined) return;
    const actual = verdict(route);
    if (INTENTIONAL_CHANGES[id] !== undefined) return;
    // A listed route: the sidebar verdict is the visible contract. Its old
    // route-guard verdict may only differ when named in ROUTE_TIGHTENED_TO_NAV.
    const expected = old.nav ?? old.route;
    expect(difference({ actual, expected })).toEqual({ gained: [], lost: [] });
    if (old.nav !== undefined) {
      const routeOnly = difference({ actual: old.route, expected: old.nav });
      const differs = routeOnly.gained.length + routeOnly.lost.length > 0;
      expect(differs).toBe(ROUTE_TIGHTENED_TO_NAV[id] !== undefined);
    }
  });

  it("names no allowlisted route that does not exist", () => {
    for (const id of [
      ...Object.keys(ROUTE_TIGHTENED_TO_NAV),
      ...Object.keys(INTENTIONAL_CHANGES),
    ]) {
      expect(baseline.routes[id]).toBeDefined();
    }
  });
});

describe("settings section gates keep every principal's verdict", () => {
  const registered = plugins.flatMap((plugin) => plugin.settings?.pages ?? []);
  const contributed = plugins.flatMap(
    (plugin) => plugin.settings?.sections ?? [],
  );
  const sections = new Map<string, { gate: Parameters<typeof evaluateGate>[0]["gate"] }>();
  for (const { descriptor } of registered) {
    for (const section of descriptor.sections) {
      sections.set(`${descriptor.id}/${section.id}`, section);
    }
  }
  for (const { contribution } of contributed) {
    sections.set(
      `${contribution.pageId}/${contribution.section.id}`,
      contribution.section,
    );
  }

  it.each(Object.keys(baseline.settingsSections).toSorted().map((key) => [key] as const))(
    "%s",
    (key) => {
      const section = sections.get(key);
      expect(section).toBeDefined();
      if (section === undefined) return;
      const actual = principals.flatMap((principal, index) =>
        evaluateGate({ gate: section.gate, principal }) ? [index] : [],
      );
      expect(
        difference({
          actual,
          expected: baseline.settingsSections[key] ?? [],
        }),
      ).toEqual({ gained: [], lost: [] });
    },
  );

  it("adds no section the baseline did not have", () => {
    expect([...sections.keys()].toSorted()).toEqual(
      Object.keys(baseline.settingsSections).toSorted(),
    );
  });
});
