/**
 * Behavioral matrix of the Gate refactor.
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
import { evaluateGate, type Gate } from "../core/common/src/index.ts";
import { gateProcedures } from "../core/common/src/gate.ts";
import { resolvePluginRoutes, type AppRoute } from "../core/frontend-api/src/index.ts";
import { resolveAppRoute } from "../core/frontend-api/src/plugin-registry.ts";
import { loadFrontendPlugins } from "./lib/load-frontend-plugins.ts";
import { buildMatrixPrincipals } from "./lib/visibility-principals.ts";

/**
 * Settings pages that became tabs of another page. The new tab is compared
 * with everything that is on it now: whoever saw ONE of the old sections sees
 * the tab, nobody else does.
 */
const MOVED_SECTIONS: Readonly<Record<string, readonly string[]>> = {
  "about/updates": ["updates/update-check", "updates/last-upgrade"],
  "about/usage-reports": [
    "usage-reporting/last-report",
    "usage-reporting/level",
    "usage-reporting/next-report",
  ],
  "backstage/links": ["backstage-links/links"],
  "backstage/setup": [
    "backstage-setup/identity-matching",
    "backstage-setup/import-preview",
    "backstage-setup/team-sync",
  ],
};

/** The `:section` route of a page that is gone (its address redirects). */
const RETIRED_ROUTES: ReadonlySet<string> = new Set(["updates.settingsSection"]);

/** A page that had no sections: the section is compared with its old route. */
const SECTION_OF_ROUTE: Readonly<Record<string, string>> = {
  "about/version": "about.page",
};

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
const SETTINGS_PAGE_TO_NAV =
  "A settings page had no route guard and a sidebar entry with a visibility predicate (signed in, any section readable); one gate now decides both and keeps the sidebar verdict, so the URL no longer opens a page the entry hid.";

export const ROUTE_TIGHTENED_TO_NAV: Readonly<Record<string, string>> = {
  "auth.apiTokens": SETTINGS_PAGE_TO_NAV,
  "auth.profile": SETTINGS_PAGE_TO_NAV,
  "auth.settings": SETTINGS_PAGE_TO_NAV,
  "auth.signIn": SETTINGS_PAGE_TO_NAV,
  "notification.settings": SETTINGS_PAGE_TO_NAV,
  "queue.settings": SETTINGS_PAGE_TO_NAV,
  "script-packages.settings": SETTINGS_PAGE_TO_NAV,
  "theme.appearance": SETTINGS_PAGE_TO_NAV,
  "telemetry.signals": SETTINGS_PAGE_TO_NAV,
  "catalog.home":
    "The Systems page had no route guard, so anyone (guests, signed-in users without catalog.system.read) could open /systems by URL while the sidebar hid it; it is now gated on catalog.system.read like its entry.",
  "catalog.groups":
    "Same as catalog.home: /systems/groups was open by URL to callers without catalog.group.read; now gated on that rule like its entry.",
  "catalog.environments":
    "Same as catalog.home: /systems/environments was open by URL to callers without catalog.environment.read; now gated on that rule like its entry.",
};

/**
 * Gates whose verdict differs from the old one by design. `may` says which
 * direction is allowed: "tighten" (only principals lost), "widen" (only
 * principals gained). Anything else must match exactly.
 */
export interface Allowance {
  may: "tighten" | "widen";
  reason: string;
}

const SETTINGS_ROUTE_TIGHTENED =
  "The settings route had no guard of its own (the page filtered its sections after opening); it is now guarded by its settings gate, so a caller who could see no section no longer opens an empty page.";
const tightened = (reason: string): Allowance => ({ may: "tighten", reason });

export const INTENTIONAL_CHANGES: Readonly<Record<string, Allowance>> = {
  "auth.profileSection": tightened(SETTINGS_ROUTE_TIGHTENED),
  "auth.changePassword": tightened(SETTINGS_ROUTE_TIGHTENED),
  "auth.accessSection": tightened(SETTINGS_ROUTE_TIGHTENED),
  "auth.teams": tightened(SETTINGS_ROUTE_TIGHTENED),
  "auth.signInSection": tightened(SETTINGS_ROUTE_TIGHTENED),
  "notification.settingsSection": tightened(SETTINGS_ROUTE_TIGHTENED),
  "notification.subscriptions": tightened(SETTINGS_ROUTE_TIGHTENED),
  "queue.settingsSection": tightened(SETTINGS_ROUTE_TIGHTENED),
  "script-packages.section": tightened(SETTINGS_ROUTE_TIGHTENED),
  "theme.appearanceSection": tightened(SETTINGS_ROUTE_TIGHTENED),
  "notification.home": tightened(
    "The notification inbox is personal; it had no guard and showed an empty inbox to guests. It is now signed-in only.",
  ),
  "api-docs.docs": {
    may: "widen",
    reason:
      "The Developer tools page is the union of its sections' gates; the GitOps kind registry section (gitops.kinds.read) is contributed to it, so a caller who can read kinds now sees the page that holds that section.",
  },
  "api-docs.section": {
    may: "widen",
    reason: "Same as api-docs.docs.",
  },
  "dashboards.list": {
    may: "widen",
    reason:
      "The create-dashboard procedure gate admits a global catalog.system.manage holder (the parent rule its backend accepts); the old capability check only knew team grants on the system type.",
  },
  "dashboards.explore": { may: "widen", reason: "Same as dashboards.list." },
  "telemetry.signals": {
    may: "widen",
    reason:
      "The signals explorer needs read on a stream kind; a higher level (operate) implies read, so holders of it are now admitted (the old check listed read and manage only).",
  },
  "telemetry.sources": {
    may: "widen",
    reason:
      "createSource is authorized by manage on a stream (its parent); global stream manage holders are admitted like the backend does.",
  },
  "telemetry.section": { may: "widen", reason: "Same as telemetry.sources." },
  "automation.allRuns": {
    may: "widen",
    reason:
      "The Runs tab is gated on its own procedure (listRuns, a listFilter read), so a team member holding a grant on an automation opens the list of the runs they can read, like the list of automations itself.",
  },
  "catalog.home": {
    may: "widen",
    reason:
      "The Systems list is gated on its own procedure (listSystems, a listFilter read), so a team member holding a grant on a system opens the list of the systems they can read; the global-only rule gate locked them out although the backend serves them (found in the 1.0 browser verification).",
  },
};

/**
 * A procedure gate is evaluated against the procedure's userType: a guest
 * (the Anonymous role holding a rule) cannot call an authenticated-only
 * procedure, so such a guest no longer sees a gate that used to test the rule
 * alone. The loss is limited to unauthenticated principals.
 */
function guestsLostToProcedure({
  gate,
  lost,
}: {
  gate: Gate;
  lost: readonly string[];
}): boolean {
  return (
    gateProcedures({ gate }).length > 0 &&
    lost.every((name) => name === "guest" || name.startsWith("guest+"))
  );
}

function assertVerdict({
  gate,
  expected,
  allowance,
}: {
  gate: Gate;
  expected: readonly number[];
  allowance?: Allowance;
}): void {
  const actual = principals.flatMap((principal, index) =>
    evaluateGate({ gate, principal }) ? [index] : [],
  );
  const { gained, lost } = difference({ actual, expected });
  const lostOk = guestsLostToProcedure({ gate, lost });
  const unexplained = {
    gained: allowance?.may === "widen" ? [] : gained,
    lost: allowance?.may === "tighten" || lostOk ? [] : lost,
  };
  expect(unexplained).toEqual({ gained: [], lost: [] });
}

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
  const ids = Object.keys(baseline.routes)
    .filter((id) => !RETIRED_ROUTES.has(id))
    .toSorted();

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
    // A listed route: the sidebar verdict is the visible contract. Its old
    // route-guard verdict may only differ when named in ROUTE_TIGHTENED_TO_NAV.
    assertVerdict({
      gate: route.gate,
      expected: old.nav ?? old.route,
      allowance: INTENTIONAL_CHANGES[id],
    });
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

export const SECTION_CHANGES: Readonly<Record<string, Allowance>> = {};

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

  const moved = new Set(Object.values(MOVED_SECTIONS).flat());
  const expectedByKey = new Map<string, number[]>([
    ...Object.entries(baseline.settingsSections).filter(([key]) => !moved.has(key)),
    ...Object.entries(MOVED_SECTIONS).map(([key, old]): [string, number[]] => [
      key,
      [...new Set(old.flatMap((entry) => baseline.settingsSections[entry] ?? []))].toSorted(
        (a, b) => a - b,
      ),
    ]),
    ...Object.entries(SECTION_OF_ROUTE).map(([key, route]): [string, number[]] => [
      key,
      baseline.routes[route]?.route ?? [],
    ]),
  ]);

  it.each([...expectedByKey.keys()].toSorted().map((key) => [key] as const))(
    "%s",
    (key) => {
      const section = sections.get(key);
      expect(section).toBeDefined();
      if (section === undefined) return;
      assertVerdict({
        gate: section.gate,
        expected: expectedByKey.get(key) ?? [],
        allowance: SECTION_CHANGES[key],
      });
    },
  );

  it("adds no section the baseline did not have", () => {
    expect([...sections.keys()].toSorted()).toEqual(
      [...expectedByKey.keys()].toSorted(),
    );
  });
});
