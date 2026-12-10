import type { Gate } from "./gate";
import {
  buildRouteDefinition,
  type RouteDefinition,
  type RouteSpec,
} from "./routes";
import {
  SETTINGS_GROUP_META,
  SETTINGS_ROOT_PATH,
  type ContributedSettingsSection,
  type SettingsPageDescriptor,
  type SettingsSectionDescriptor,
} from "./settings";

/**
 * Routes of a settings page, SYNTHESIZED from its descriptor (F3). A settings
 * page is declared once (`defineSettingsPage`); its URL, IA node, label, order,
 * keywords, icon and legacy paths all come from that declaration, so there is
 * no hand-written `RouteSpec` to drift from it.
 *
 * Route ids are stored (starred pages, findability counters): a page that
 * already shipped keeps its keys through `descriptor.routes` / `section.route`
 * / `subRoutes[].key`. A new page needs none.
 */

/** `access-control` -> `accessControl`. */
function camelCase(value: string): string {
  return value.replaceAll(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase());
}

/** The routes a settings page descriptor produces. */
export interface SettingsRouteSet {
  /** `/settings/<id>`. */
  page: RouteDefinition;
  /** `/settings/<id>/:section`. */
  section: RouteDefinition<"section">;
  /** Dedicated section pages, by section id (`/settings/<id>/<section>`). */
  sections: Readonly<Record<string, RouteDefinition>>;
  /** Sub-pages, by their declared `path`. */
  subRoutes: Readonly<Record<string, RouteDefinition>>;
  /** Every route above, page first. */
  all: readonly RouteDefinition[];
}

function relativePath(...segments: string[]): string {
  return `/${segments.map((segment) => segment.replace(/^\/+|\/+$/g, "")).filter(Boolean).join("/")}`;
}

/** The route set of a settings page (pure; no registry needed). */
export function settingsRoutes(page: SettingsPageDescriptor): SettingsRouteSet {
  const node = SETTINGS_GROUP_META[page.group].iaNode;
  const pageKey = page.routes?.page ?? camelCase(page.id);
  const sectionKey = page.routes?.section ?? `${pageKey}Section`;
  const build = ({
    key,
    spec,
  }: {
    key: string;
    spec: Pick<RouteSpec, "path" | "legacy"> & { ia: RouteDefinition["ia"] };
  }): RouteDefinition =>
    buildRouteDefinition({
      pluginId: page.pluginId,
      key,
      mount: SETTINGS_ROOT_PATH,
      spec: spec as RouteSpec,
    });

  const pageRoute = build({
    key: pageKey,
    spec: {
      path: relativePath(page.id),
      legacy: page.routes?.legacy,
      ia: {
        parent: node,
        label: page.label,
        order: page.order ?? 0,
        icon: page.icon,
        ...(page.keywords === undefined ? {} : { keywords: page.keywords }),
      },
    },
  });
  const sectionRoute = build({
    key: sectionKey,
    spec: {
      path: relativePath(page.id, ":section"),
      ia: { parent: node, label: page.label, listed: false },
    },
  }) as RouteDefinition<"section">;

  const sections: Record<string, RouteDefinition> = {};
  for (const section of page.sections) {
    if (section.route === undefined) continue;
    sections[section.id] = build({
      key: section.route.key,
      spec: {
        path: relativePath(page.id, section.id),
        legacy: section.route.legacy,
        ia: {
          parentRoute: pageRoute.id,
          label: section.label,
          ...(section.keywords === undefined ? {} : { keywords: section.keywords }),
        },
      },
    });
  }
  const subRoutes: Record<string, RouteDefinition> = {};
  for (const sub of page.subRoutes ?? []) {
    subRoutes[sub.path] = build({
      key: sub.key,
      spec: {
        path: relativePath(page.id, sub.path),
        legacy: sub.legacy,
        ia: { parentRoute: pageRoute.id, label: sub.label },
      },
    });
  }
  return {
    page: pageRoute,
    section: sectionRoute,
    sections,
    subRoutes,
    all: [
      pageRoute,
      sectionRoute,
      ...Object.values(sections),
      ...Object.values(subRoutes),
    ],
  };
}

/**
 * The route of a section another plugin contributes to a page, when it is
 * served by its own page (`section.route`); undefined otherwise. Carries no
 * `ia`: which settings group it belongs to is the target page's, which the
 * contributor never imports. The frontend registry places it.
 */
export function settingsSectionRoute(
  contribution: ContributedSettingsSection,
): RouteDefinition | undefined {
  const { section } = contribution;
  if (section.route === undefined) return undefined;
  return buildRouteDefinition({
    pluginId: contribution.pluginId,
    key: section.route.key,
    mount: SETTINGS_ROOT_PATH,
    spec: {
      path: relativePath(contribution.pageId, section.id),
      legacy: section.route.legacy,
    },
  });
}

/**
 * The gate of a settings page route: the union of its sections (own and
 * contributed), so the page is reachable when any section is. The settings
 * shell then shows only the sections the caller may see.
 */
export function settingsPageGate({
  page,
  contributed = [],
}: {
  page: Pick<SettingsPageDescriptor, "sections">;
  contributed?: readonly Pick<SettingsSectionDescriptor, "gate">[];
}): Gate {
  const gates = [...page.sections, ...contributed].map(({ gate }) => gate);
  return gates.length === 1 ? gates[0] : { any: gates };
}
