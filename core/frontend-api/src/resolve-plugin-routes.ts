import { pluginError } from "@checkstack/common";
import {
  settingsPageGate,
  settingsRoutes,
  settingsSectionRoute,
  type RouteDefinition,
  type Text,
} from "@checkstack/common";
import type { FrontendPlugin, PluginRoute } from "./plugin";
import type {
  SettingsPageLoader,
  SettingsPageRegistration,
  SettingsSectionRegistration,
} from "./settings";

/**
 * Every route a plugin registers: the ones it lists in `routes` PLUS the ones
 * synthesized from its settings registrations (F3).
 *
 * A settings page declares no route. From its descriptor the registry derives
 * `/settings/<id>`, `/settings/<id>/:section`, the dedicated pages of sections
 * that have their own URL and the descriptor's sub-pages: path, IA node,
 * label, order, keywords, icon, legacy paths and gate (the union of the
 * sections' gates, so the page opens when any section does). A section another
 * plugin contributes with its own page is placed under the target page.
 *
 * Pure: the registry, the IA audit, the tour check and the capability audit
 * all call it, so they see the same routes the app renders.
 */
export function resolvePluginRoutes({
  plugin,
  plugins,
}: {
  plugin: FrontendPlugin;
  /** Every registered plugin (contributed sections come from other plugins). */
  plugins: readonly FrontendPlugin[];
}): PluginRoute[] {
  const routes: PluginRoute[] = [...(plugin.routes ?? [])];
  const contributions = plugins.flatMap(
    (candidate) => candidate.settings?.sections ?? [],
  );

  for (const registration of plugin.settings?.pages ?? []) {
    routes.push(...pageRoutes({ registration, contributions }));
  }

  const pages = plugins.flatMap((candidate) => candidate.settings?.pages ?? []);
  for (const registration of plugin.settings?.sections ?? []) {
    const route = contributedRoute({ registration, pages });
    if (route !== undefined) routes.push(route);
  }
  return routes;
}

/** `resolvePluginRoutes` for every plugin, keyed by plugin id. */
export function resolveAllPluginRoutes({
  plugins,
}: {
  plugins: readonly FrontendPlugin[];
}): Map<string, PluginRoute[]> {
  return new Map(
    plugins.map((plugin) => [
      plugin.metadata.pluginId,
      resolvePluginRoutes({ plugin, plugins }),
    ]),
  );
}

function requireLoader({
  loader,
  what,
  pageId,
}: {
  loader: SettingsPageLoader | undefined;
  what: string;
  pageId: string;
}): SettingsPageLoader {
  if (loader === undefined) {
    throw pluginError({ code: "CSP611", message: `Settings page "${pageId}": ${what} has no loader. Add it to the page registration.` });
  }
  return loader;
}

function pageRoutes({
  registration,
  contributions,
}: {
  registration: SettingsPageRegistration;
  contributions: readonly SettingsSectionRegistration[];
}): PluginRoute[] {
  const { descriptor } = registration;
  const set = settingsRoutes(descriptor);
  const contributed = contributions
    .filter((entry) => entry.contribution.pageId === descriptor.id)
    .map((entry) => entry.contribution.section);
  const pageGate = settingsPageGate({ page: descriptor, contributed });
  const scope = registration.scope;
  const make = ({
    route,
    load,
    gate,
  }: {
    route: RouteDefinition;
    load: SettingsPageLoader;
    gate: PluginRoute["gate"];
  }): PluginRoute => ({
    route,
    load,
    gate,
    ...(scope === undefined ? {} : { scope }),
  });

  // Sections other plugins contribute to this page are searchable
  // sub-features of it too (command palette, settings search).
  const pageRoute = withContributedSections({ route: set.page, contributed });
  const routes: PluginRoute[] = [
    make({ route: pageRoute, load: registration.load, gate: pageGate }),
    ...(set.section === undefined
      ? []
      : [make({ route: set.section, load: registration.load, gate: pageGate })]),
  ];
  for (const section of descriptor.sections) {
    const route = set.sections[section.id];
    if (route === undefined) continue;
    routes.push(
      make({
        route,
        gate: section.gate,
        load: requireLoader({
          loader: registration.sectionLoads?.[section.id],
          what: `the section "${section.id}" with its own route`,
          pageId: descriptor.id,
        }),
      }),
    );
  }
  for (const sub of descriptor.subRoutes ?? []) {
    routes.push(
      make({
        route: set.subRoutes[sub.path],
        gate: sub.gate ?? pageGate,
        load: requireLoader({
          loader: registration.subRouteLoads?.[sub.path],
          what: `the sub-route "${sub.path}"`,
          pageId: descriptor.id,
        }),
      }),
    );
  }
  return routes;
}

/**
 * The own page of a contributed section (`section.route`), placed under the
 * page it is contributed to. Undefined when the section has no own page, or
 * its target page is not registered (the URL then resolves nowhere anyway).
 */
function contributedRoute({
  registration,
  pages,
}: {
  registration: SettingsSectionRegistration;
  pages: readonly SettingsPageRegistration[];
}): PluginRoute | undefined {
  const { contribution } = registration;
  const base = settingsSectionRoute(contribution);
  if (base === undefined) return undefined;
  const target = pages.find(
    (page) => page.descriptor.id === contribution.pageId,
  );
  if (target === undefined) return undefined;
  if (registration.load === undefined) {
    throw pluginError({ code: "CSP611", message: `Settings section "${contribution.pageId}/${contribution.section.id}" has its own route but no loader.` });
  }
  const route: RouteDefinition = {
    ...base,
    ia: {
      parentRoute: settingsRoutes(target.descriptor).page.id,
      label: contribution.section.label,
    },
  };
  return {
    route,
    load: registration.load,
    gate: contribution.section.gate,
    ...(registration.scope === undefined ? {} : { scope: registration.scope }),
  };
}

function withContributedSections({
  route,
  contributed,
}: {
  route: RouteDefinition;
  contributed: readonly { id: string; label: Text; keywords?: readonly string[] }[];
}): RouteDefinition {
  if (contributed.length === 0 || route.ia === undefined || !("parent" in route.ia)) return route;
  const own = route.ia.sections ?? [];
  const known = new Set(own.map((section) => section.id));
  const extra = contributed
    .filter((section) => !known.has(section.id))
    .map((section) => ({
      id: section.id,
      label: section.label,
      ...(section.keywords === undefined ? {} : { keywords: section.keywords }),
    }));
  return { ...route, ia: { ...route.ia, sections: [...own, ...extra] } };
}
