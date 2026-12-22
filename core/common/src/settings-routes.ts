import { pluginError } from "./plugin-errors";
import type { Gate } from "./gate";
import type { IaPlacementSpec } from "./ia";
import {
  buildRouteDefinition,
  type ExtractParams,
  type PluginRoutes,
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
  /**
   * `/settings/<id>/:section`. Absent when a sub-route is a bare `/:param`
   * page: it has the same URL shape, so the section route would shadow it.
   */
  section?: RouteDefinition<"section">;
  /** Dedicated section pages, by section id (`/settings/<id>/<section>`). */
  sections: Readonly<Record<string, RouteDefinition>>;
  /** Sub-pages, by their declared `path`. */
  subRoutes: Readonly<Record<string, RouteDefinition>>;
  /** Every route above, page first. */
  all: readonly RouteDefinition[];
}

/** `/:name` (one bare parameter): the same URL shape as `/:section`. */
function isBareParamPath(path: string): boolean {
  return /^\/:[^/]+$/.test(path);
}

function relativePath(...segments: string[]): string {
  // Split rather than trim with a regex: linear on any input (CodeQL ReDoS).
  return `/${segments.flatMap((segment) => segment.split("/")).filter(Boolean).join("/")}`;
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
    spec: Pick<RouteSpec, "path" | "legacy"> & { ia: IaPlacementSpec };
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
        // The page's own sections are searchable sub-features (palette,
        // settings search, docs location check), as hand-written routes had.
        sections: page.sections.map((section) => ({
          id: section.id,
          label: section.label,
          ...(section.keywords === undefined ? {} : { keywords: section.keywords }),
        })),
      },
    },
  });
  const shadowed = (page.subRoutes ?? []).some((sub) => isBareParamPath(sub.path));
  const sectionRoute = shadowed
    ? undefined
    : (build({
        key: sectionKey,
        spec: {
          path: relativePath(page.id, ":section"),
          ia: { parent: node, label: page.label, listed: false },
        },
      }) as RouteDefinition<"section">);

  const sections: Record<string, RouteDefinition> = {};
  for (const section of page.sections) {
    if (section.route === undefined) continue;
    sections[section.id] = build({
      key: section.route.key,
      spec: {
        path: relativePath(page.id, section.id),
        legacy: section.route.legacy,
        ia: {
          parentRoute: pageRoute,
          label: section.label,
          ...(section.keywords === undefined ? {} : { keywords: section.keywords }),
        },
      },
    });
  }
  const subRoutes: Record<string, RouteDefinition> = {};
  const subByKey = new Map<string, RouteDefinition>();
  for (const sub of page.subRoutes ?? []) {
    const parent = sub.parent === undefined ? pageRoute : subByKey.get(sub.parent);
    if (parent === undefined) {
      throw pluginError({ code: "CSP313", message: `Settings page "${page.id}": sub-route "${sub.path}" names the parent "${sub.parent}", which is not a sub-route declared before it.` });
    }
    const route = build({
      key: sub.key,
      spec: {
        path: relativePath(page.id, sub.path),
        legacy: sub.legacy,
        ia: { parentRoute: parent, label: sub.label },
      },
    });
    subRoutes[sub.path] = route;
    subByKey.set(sub.key, route);
  }
  return {
    page: pageRoute,
    section: sectionRoute,
    sections,
    subRoutes,
    all: [
      pageRoute,
      ...(sectionRoute === undefined ? [] : [sectionRoute]),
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

// ─── Typed route map ────────────────────────────────────────────────────────

/** `access-control` -> `accessControl` (the default route key of a page id). */
type CamelCase<S extends string> = S extends `${infer A}-${infer B}`
  ? `${A}${Capitalize<CamelCase<B>>}`
  : S;

type PageKey<P> = P extends { routes: { page: infer K extends string } }
  ? K
  : P extends { id: infer I extends string }
    ? CamelCase<I>
    : never;

type SectionKey<P> = P extends { routes: { section: infer K extends string } }
  ? K
  : `${PageKey<P>}Section`;

type DedicatedSectionRoutes<P> = P extends {
  sections: readonly (infer S)[];
}
  ? {
      [X in Extract<S, { route: { key: string } }> as X["route"]["key"]]: RouteDefinition<never>;
    }
  : Record<never, never>;

type SubRouteRoutes<P> = P extends { subRoutes: readonly (infer S)[] }
  ? {
      [X in Extract<S, { key: string; path: string }> as X["key"]]: RouteDefinition<
        ExtractParams<X["path"]>
      >;
    }
  : Record<never, never>;

type BarePathOf<S> = S extends { path: `/:${infer R}` }
  ? R extends `${string}/${string}`
    ? never
    : S
  : never;

/** True when a sub-route is a bare `/:param` page (the section route is omitted). */
type ShadowsSectionRoute<P> = P extends { subRoutes: readonly (infer S)[] }
  ? [BarePathOf<S>] extends [never]
    ? false
    : true
  : false;

type SectionRouteEntry<P> =
  ShadowsSectionRoute<P> extends true
    ? Record<never, never>
    : { [K in SectionKey<P>]: RouteDefinition<"section"> };

/** The route map of a settings page, keyed by route key with typed params. */
export type SettingsRouteMap<P> = {
  [K in PageKey<P>]: RouteDefinition<never>;
} & SectionRouteEntry<P> & DedicatedSectionRoutes<P> &
  SubRouteRoutes<P>;

/**
 * The routes of a settings page as a `PluginRoutes` object, keyed by the route
 * keys the descriptor declares (`routes.page`, the section routes, the
 * sub-routes), so callers keep writing
 * `resolveRoute(secretsRoutes.routes.detail, { name })` with checked params.
 * Combine with a plugin's other routes through `mergeRoutes`.
 *
 * @example
 * ```ts
 * export const secretsRoutes = settingsRouteMap(secretsSettingsPage);
 * ```
 */
export function settingsRouteMap<const P extends SettingsPageDescriptor>(
  page: P,
): PluginRoutes<SettingsRouteMap<P>> {
  const set = settingsRoutes(page);
  const routes: Record<string, RouteDefinition<string>> = {};
  for (const route of set.all) {
    routes[route.id.slice(page.pluginId.length + 1)] = route;
  }
  return {
    pluginId: page.pluginId,
    routes,
  } as unknown as PluginRoutes<SettingsRouteMap<P>>;
}
