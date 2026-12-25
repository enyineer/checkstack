/**
 * IA placement audit (pure). `bun run check:ia` runs it over every frontend
 * plugin in the repo and fails CI on any gap. See
 * `.claude/rules/ia-placement.md` for the contract it enforces.
 */
import {
  resolveText,
  SETTINGS_GROUP_META,
  SETTINGS_ROOT_PATH,
  IaNodes,
  settingsRoutes,
  settingsSectionRoute,
} from "@checkstack/common";
import {
  iaNodeParent,
  isExemptPlacement,
  isIaNodeId,
  isNodePlacement,
  isRoutePlacement,
  mountViolation,
  subRouteSectionClash,
} from "@checkstack/common/host";
import type { FrontendPlugin } from "./plugin";
import {
  findRouteConflicts,
  resolveAppRoute,
  type AppRoute,
} from "./plugin-registry";
import { resolvePluginRoutes } from "./resolve-plugin-routes";

/**
 * What the compiler now enforces and this audit therefore no longer checks:
 * every route declares `ia` (required on `RouteSpec`), only a listed placement
 * has an `icon`, a mount is one of the reserved nouns (typed), a local
 * `parentRoute` names a route of the same call, and a settings page's route is
 * synthesized from its descriptor (so its section cannot disagree).
 */
export type IaGapKind =
  | "unknown-parent-node"
  | "unknown-parent-route"
  | "parent-cycle"
  | "duplicate-path"
  | "legacy-shadows-canonical"
  | "duplicate-legacy"
  | "invalid-mount"
  | "orphan-config-path"
  | "not-sentence-case"
  | "empty-label"
  | "settings-page-not-descriptor"
  | "sidebar-area-mismatch"
  | "settings-section-shadowed";

export interface IaGap {
  kind: IaGapKind;
  pluginId: string;
  routeId?: string;
  message: string;
}

/**
 * Words that may stay capitalized inside a sentence-case label: acronyms,
 * product and brand names.
 */
export const DEFAULT_SENTENCE_CASE_ALLOWLIST: readonly string[] = [
  "AI",
  "API",
  "Checkstack",
  "GitOps",
  "Jira",
  "LDAP",
  "MCP",
  "SAML",
  "SLO",
  "SLOs",
  "Slack",
  "Webex",
];

/**
 * True when every word after the first is lowercase, an acronym (all caps) or
 * on the allowlist. "Health checks" passes; "Health Checks" fails.
 */
export function isSentenceCase({
  label,
  allowlist = DEFAULT_SENTENCE_CASE_ALLOWLIST,
}: {
  label: string;
  allowlist?: readonly string[];
}): boolean {
  const allowed = new Set(allowlist);
  const words = label.split(/\s+/).filter((word) => word !== "");
  return words.slice(1).every((raw) => {
    const word = raw.replaceAll(/[^\p{L}\p{N}]/gu, "");
    if (word === "" || !/^\p{Lu}/u.test(word)) return true;
    if (allowed.has(word)) return true;
    return word.length > 1 && word === word.toUpperCase();
  });
}

/** The IA nodes of the settings groups. */
const SETTINGS_NODES: ReadonlySet<string> = new Set(
  Object.values(SETTINGS_GROUP_META).map((meta) => meta.iaNode),
);

/** Every node whose breadcrumb starts at "Settings". */
const SETTINGS_AREA_NODES: ReadonlySet<string> = new Set([
  ...SETTINGS_NODES,
  ...Object.values(IaNodes).filter(
    (id) => id === IaNodes.settings || iaNodeParent(id) === IaNodes.settings,
  ),
]);

/** Routes synthesized from a settings descriptor are mounted under `/settings`. */
function isUnderSettingsRoot(path: string): boolean {
  return path === SETTINGS_ROOT_PATH || path.startsWith(`${SETTINGS_ROOT_PATH}/`);
}

function firstSegment(path: string): string {
  const [, segment = ""] = path.split("/");
  return `/${segment}`;
}

function auditRoutePlacement({
  route,
  knownRouteIds,
  sentenceCaseAllowlist,
}: {
  route: AppRoute;
  knownRouteIds: ReadonlySet<string>;
  sentenceCaseAllowlist: readonly string[];
}): IaGap[] {
  const gaps: IaGap[] = [];
  const base = { pluginId: route.pluginId, routeId: route.id };
  const ia = route.ia;

  if (isNodePlacement(ia) && !isIaNodeId(ia.parent)) {
    gaps.push({
      ...base,
      kind: "unknown-parent-node",
      message: `route "${route.id}" attaches to unknown IA node "${ia.parent}"; plugins cannot add level-1 nodes (use one of IaNodes)`,
    });
  }
  if (isRoutePlacement(ia) && !knownRouteIds.has(ia.parentRoute)) {
    gaps.push({
      ...base,
      kind: "unknown-parent-route",
      message: `route "${route.id}" names parentRoute "${ia.parentRoute}", which no plugin registers`,
    });
  }
  if (ia !== undefined && !isExemptPlacement(ia)) {
    const label = resolveText(ia.label);
    if (label.trim() === "") {
      gaps.push({
        ...base,
        kind: "empty-label",
        message: `route "${route.id}" has an empty ia.label`,
      });
    } else if (
      !isSentenceCase({ label, allowlist: sentenceCaseAllowlist })
    ) {
      gaps.push({
        ...base,
        kind: "not-sentence-case",
        message: `route "${route.id}" label "${label}" is not sentence case`,
      });
    }
  }
  if (
    isNodePlacement(ia) &&
    ia.listed !== false &&
    SETTINGS_NODES.has(ia.parent) &&
    !isUnderSettingsRoot(route.fullPath)
  ) {
    gaps.push({
      ...base,
      kind: "settings-page-not-descriptor",
      message: `route "${route.id}" is listed under settings node "${ia.parent}" as a hand-written route; a settings page is declared once with defineSettingsPage (routes from settingsRouteMap), or the page belongs under a non-settings IA node`,
    });
  }
  const violation = mountViolation({
    pluginId: route.pluginId,
    mount: firstSegment(route.fullPath),
  });
  if (violation !== undefined) {
    gaps.push({ ...base, kind: "invalid-mount", message: violation });
  }
  if (route.fullPath.split("/").includes("config")) {
    gaps.push({
      ...base,
      kind: "orphan-config-path",
      message: `route "${route.id}" (${route.fullPath}) is a "/config" page; merge it into its working view instead`,
    });
  }
  return gaps;
}

function findCycles({ routes }: { routes: readonly AppRoute[] }): IaGap[] {
  const parentOf = new Map<string, string>();
  for (const route of routes) {
    if (isRoutePlacement(route.ia)) parentOf.set(route.id, route.ia.parentRoute);
  }
  const gaps: IaGap[] = [];
  for (const route of routes) {
    const seen = new Set<string>([route.id]);
    let current = parentOf.get(route.id);
    while (current !== undefined) {
      if (current === route.id) {
        gaps.push({
          kind: "parent-cycle",
          pluginId: route.pluginId,
          routeId: route.id,
          message: `route "${route.id}" is its own ancestor via parentRoute`,
        });
        break;
      }
      if (seen.has(current)) break;
      seen.add(current);
      current = parentOf.get(current);
    }
  }
  return gaps;
}

/**
 * The breadcrumb follows the IA placement, the sidebar follows the address
 * (everything under `/settings` shows the settings sidebar). A page whose two
 * disagree says "Settings" above an app sidebar, or the other way round. A
 * route whose ancestors are not all registered here is skipped: an unknown
 * parent is its own gap.
 */
function findAreaMismatches({ routes }: { routes: readonly AppRoute[] }): IaGap[] {
  const byId = new Map(routes.map((route) => [route.id, route]));
  const rootNodeOf = (route: AppRoute): string | undefined => {
    const seen = new Set<string>();
    let current: AppRoute | undefined = route;
    while (current !== undefined && !seen.has(current.id)) {
      seen.add(current.id);
      if (isNodePlacement(current.ia)) return current.ia.parent;
      current = isRoutePlacement(current.ia)
        ? byId.get(current.ia.parentRoute)
        : undefined;
    }
    return undefined;
  };
  return routes.flatMap((route): IaGap[] => {
    const node = rootNodeOf(route);
    if (node === undefined) return [];
    const crumb = SETTINGS_AREA_NODES.has(node);
    if (crumb === isUnderSettingsRoot(route.fullPath)) return [];
    return [
      {
        kind: "sidebar-area-mismatch",
        pluginId: route.pluginId,
        routeId: route.id,
        message: crumb
          ? `route "${route.id}" (${route.fullPath}) has a breadcrumb that starts at Settings, but its address is outside "${SETTINGS_ROOT_PATH}", so it shows the app's sidebar. Move it under "${SETTINGS_ROOT_PATH}" (keep the old address in \`legacy\`) or give it a parent outside Settings`
          : `route "${route.id}" (${route.fullPath}) shows the settings sidebar, but its breadcrumb starts at "${node}". Give it a parent under Settings or move it out of "${SETTINGS_ROOT_PATH}"`,
      },
    ];
  });
}

/**
 * `/settings/<page>/<section>` is the address of a section. A hand-written
 * route at the same address hides the section or is never reached itself, so
 * it is a gap that names both. (Sub-routes a page DECLARES are checked by
 * `defineSettingsPage`.)
 */
function findShadowedSections({
  plugins,
  routes,
}: {
  plugins: readonly FrontendPlugin[];
  routes: readonly AppRoute[];
}): IaGap[] {
  const contributions = plugins.flatMap((plugin) =>
    (plugin.settings?.sections ?? []).map(({ contribution }) => contribution),
  );
  const pages = plugins.flatMap((plugin) =>
    (plugin.settings?.pages ?? []).map(({ descriptor }) => descriptor),
  );
  const own = new Set([
    ...pages.flatMap((page) => settingsRoutes(page).all.map((route) => route.id)),
    ...contributions.flatMap((entry) => settingsSectionRoute(entry)?.id ?? []),
  ]);
  return pages.flatMap((page) => {
    const root = `${SETTINGS_ROOT_PATH}/${page.id}/`;
    const sectionIds = [
      ...page.sections.map((section) => section.id),
      ...contributions
        .filter((entry) => entry.pageId === page.id)
        .map((entry) => entry.section.id),
    ];
    return routes.flatMap((route): IaGap[] => {
      if (own.has(route.id) || !route.fullPath.startsWith(root)) return [];
      const clash = subRouteSectionClash({
        path: `/${route.fullPath.slice(root.length)}`,
        sectionIds,
      });
      if (clash === undefined) return [];
      return [
        {
          kind: "settings-section-shadowed",
          pluginId: route.pluginId,
          routeId: route.id,
          message: `route "${route.id}" (${route.fullPath}) on the settings page "${page.id}" of "${page.pluginId}": ${clash}`,
        },
      ];
    });
  });
}

/**
 * Audit every plugin's routes. Returns all gaps (empty = clean).
 */
export function auditIaPlacement({
  plugins,
  sentenceCaseAllowlist = DEFAULT_SENTENCE_CASE_ALLOWLIST,
  externalRouteIds = [],
}: {
  plugins: readonly FrontendPlugin[];
  sentenceCaseAllowlist?: readonly string[];
  /**
   * Route ids registered by plugins OUTSIDE the audited set (the host app,
   * another plugin), so a `parentRoute` naming one is not reported unknown.
   * `checkstack-scripts doctor` audits one plugin at a time and passes these.
   */
  externalRouteIds?: Iterable<string>;
}): IaGap[] {
  const gaps: IaGap[] = [];
  const registered: AppRoute[] = [];
  const entries: { route: AppRoute }[] = [];

  for (const plugin of plugins) {
    const incoming = resolvePluginRoutes({ plugin, plugins }).map((route) => ({
      route: resolveAppRoute(route),
    }));
    for (const conflict of findRouteConflicts({
      existing: registered,
      incoming: incoming.map((entry) => entry.route),
    })) {
      gaps.push({ ...conflict, pluginId: plugin.metadata.pluginId });
    }
    registered.push(...incoming.map((entry) => entry.route));
    entries.push(...incoming);
  }

  const knownRouteIds = new Set([
    ...registered.map((route) => route.id),
    ...externalRouteIds,
  ]);
  for (const entry of entries) {
    gaps.push(
      ...auditRoutePlacement({
        ...entry,
        knownRouteIds,
        sentenceCaseAllowlist,
      }),
    );
  }
  gaps.push(
    ...findCycles({ routes: registered }),
    ...findAreaMismatches({ routes: registered }),
    ...findShadowedSections({ plugins, routes: registered }),
  );
  return gaps;
}
