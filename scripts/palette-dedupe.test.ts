import { NO_TEAM_GRANTS } from "../core/common/src/index";
/**
 * Guard (UX critic M6, re-check M6): the command palette lists one row per
 * thing. "theme" returned Theme twice: a page row and a settings row whose
 * crumb read "Settings > Personal > Appearance > Theme > Theme" (a field named
 * like its section).
 *
 * Over the REAL registries (every `*-common` settings descriptor and every
 * frontend plugin's routes):
 * - no settings search entry has a breadcrumb that repeats a crumb;
 * - no two settings search entries share a label on the same page;
 * - for every searchable label, the merged palette (pages + settings) has no
 *   two rows with the same title on the same page.
 */
import { Glob } from "bun";
import { beforeAll, describe, expect, it } from "bun:test";
import {
  buildSettingsRegistry,
  buildSettingsSearchIndex,
  resolveText,
  type ContributedSettingsSection,
  type GatePrincipal,
  type ResolvedSettingsPage,
  type SettingsPageDescriptor,
  type SettingsSearchEntry,
} from "../core/common/src/index.ts";
import {
  isContributedSettingsSection,
  isSettingsPageDescriptor,
} from "../core/common/src/settings.ts";
import {
  resolveAllPluginRoutes,
} from "../core/frontend-api/src/resolve-plugin-routes.ts";
import { settingsSearchResults } from "../core/command-backend/src/settings-registry.ts";
import {
  buildPageIndex,
  searchPageIndex,
  type IndexableRoute,
} from "../core/command-frontend/src/page-index.logic.ts";
import { mergePaletteResults } from "../core/command-frontend/src/palette-results.logic.ts";
import { loadFrontendPlugins } from "./lib/load-frontend-plugins.ts";

const admin: GatePrincipal = {
  isAuthenticated: true,
  accessRules: ["*"],
  isInAnyTeam: true,
  managesAnyTeam: true,
  teamGrants: NO_TEAM_GRANTS,
};

let pages: ResolvedSettingsPage[] = [];
let entries: SettingsSearchEntry[] = [];
let routes: IndexableRoute[] = [];

beforeAll(async () => {
  const descriptors: SettingsPageDescriptor[] = [];
  const contributions: ContributedSettingsSection[] = [];
  for await (const file of new Glob("core/*-common/src/settings.ts").scan(".")) {
    const mod = (await import(`../${file}`)) as Record<string, unknown>;
    for (const exported of Object.values(mod)) {
      if (isSettingsPageDescriptor(exported)) descriptors.push(exported);
      else if (isContributedSettingsSection(exported)) contributions.push(exported);
    }
  }
  pages = buildSettingsRegistry({ pages: descriptors, sections: contributions }).pages;
  entries = buildSettingsSearchIndex({ pages });
  const { plugins } = await loadFrontendPlugins();
  routes = [...resolveAllPluginRoutes({ plugins }).values()].flatMap((pluginRoutes) =>
    pluginRoutes.map(({ route }) => ({ id: route.id, path: route.fullPath, ia: route.ia })),
  );
});

const pageOf = (route: string) => route.split("#")[0];

describe("command palette: one row per thing", () => {
  it("loads the real registries", () => {
    expect(pages.length).toBeGreaterThan(15);
    expect(routes.length).toBeGreaterThan(50);
  });

  it("repeats no crumb in a settings breadcrumb", () => {
    const offenders = entries
      .filter((entry) => {
        const crumbs = entry.breadcrumb.split(" > ").map((crumb) => crumb.toLowerCase());
        return crumbs.some((crumb, index) => index > 0 && crumb === crumbs[index - 1]);
      })
      .map((entry) => entry.breadcrumb);
    expect(offenders).toEqual([]);
  });

  it("indexes each label once per settings page", () => {
    const seen = new Map<string, string>();
    const offenders: string[] = [];
    for (const entry of entries) {
      const key = `${entry.label.toLowerCase()} @ ${pageOf(entry.path)}`;
      const earlier = seen.get(key);
      if (earlier) offenders.push(`${entry.breadcrumb} duplicates ${earlier}`);
      else seen.set(key, entry.breadcrumb);
    }
    expect(offenders).toEqual([]);
  });

  it("merges pages and settings into one row per title and page", () => {
    const pageEntries = buildPageIndex({
      routes,
      isVisible: () => true,
      contextOf: () => undefined,
    });
    const queries = new Set([
      "theme",
      "sign in",
      ...entries.map((entry) => entry.label.toLowerCase()),
      ...routes.flatMap((route) =>
        route.ia && !("exempt" in route.ia) ? [resolveText(route.ia.label).toLowerCase()] : [],
      ),
    ]);
    const offenders: string[] = [];
    for (const query of queries) {
      const rows = mergePaletteResults({
        query,
        slot: [],
        pages: searchPageIndex({ entries: pageEntries, query }),
        backend: settingsSearchResults({ pages, principal: admin, query }),
      });
      const seen = new Set<string>();
      for (const row of rows) {
        if (row.route === undefined) continue;
        const key = `${row.title.toLowerCase()} @ ${pageOf(row.route)}`;
        if (seen.has(key)) offenders.push(`"${query}": ${key}`);
        seen.add(key);
      }
    }
    expect(offenders).toEqual([]);
  });
});
