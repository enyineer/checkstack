/**
 * IA placement audit (pure). `bun run check:ia` runs it over every frontend
 * plugin in the repo and fails CI on any gap. See
 * `.claude/rules/ia-placement.md` for the contract it enforces.
 */
import {
  SETTINGS_GROUP_META,
  SETTINGS_ROOT_PATH,
  type SettingsGroup,
  isExemptPlacement,
  isIaNodeId,
  isNodePlacement,
  isRoutePlacement,
  mountViolation,
} from "@checkstack/common";
import type { FrontendPlugin } from "./plugin";
import {
  findRouteConflicts,
  resolveAppRoute,
  type AppRoute,
} from "./plugin-registry";

export type IaGapKind =
  | "missing-ia"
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
  | "nav-without-listed"
  | "settings-group-mismatch";

export interface IaGap {
  kind: IaGapKind;
  pluginId: string;
  routeId?: string;
  message: string;
}

/**
 * Words that may stay capitalised inside a sentence-case label: acronyms,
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

function firstSegment(path: string): string {
  const [, segment = ""] = path.split("/");
  return `/${segment}`;
}

function auditRoutePlacement({
  route,
  knownRouteIds,
  sentenceCaseAllowlist,
  configPathAllowlist,
  declaredIa,
  navIcon,
}: {
  route: AppRoute;
  knownRouteIds: ReadonlySet<string>;
  sentenceCaseAllowlist: readonly string[];
  configPathAllowlist: ReadonlySet<string>;
  declaredIa: boolean;
  navIcon: boolean;
}): IaGap[] {
  const gaps: IaGap[] = [];
  const base = { pluginId: route.pluginId, routeId: route.id };
  const ia = route.ia;

  if (!declaredIa || ia === undefined) {
    gaps.push({
      ...base,
      kind: "missing-ia",
      message: `route "${route.id}" (${route.fullPath}) declares no ia placement in its *-common routes`,
    });
  }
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
    if (ia.label.trim() === "") {
      gaps.push({
        ...base,
        kind: "empty-label",
        message: `route "${route.id}" has an empty ia.label`,
      });
    } else if (
      !isSentenceCase({ label: ia.label, allowlist: sentenceCaseAllowlist })
    ) {
      gaps.push({
        ...base,
        kind: "not-sentence-case",
        message: `route "${route.id}" label "${ia.label}" is not sentence case`,
      });
    }
  }
  const listed = isNodePlacement(ia) && ia.listed !== false;
  if (navIcon && !listed) {
    gaps.push({
      ...base,
      kind: "nav-without-listed",
      message: `route "${route.id}" sets nav.icon but is not a listed child (ia.parent with listed !== false)`,
    });
  }
  const violation = mountViolation({
    pluginId: route.pluginId,
    mount: firstSegment(route.fullPath),
  });
  if (violation !== undefined) {
    gaps.push({ ...base, kind: "invalid-mount", message: violation });
  }
  if (
    route.fullPath.split("/").includes("config") &&
    !configPathAllowlist.has(route.id)
  ) {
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
 * Audit every plugin's routes. Returns all gaps (empty = clean).
 *
 * @param configPathAllowlist route ids allowed to keep a `config` path
 *   segment until their page is merged into its working view.
 */
export function auditIaPlacement({
  plugins,
  sentenceCaseAllowlist = DEFAULT_SENTENCE_CASE_ALLOWLIST,
  configPathAllowlist = [],
  settingsPages = [],
}: {
  plugins: readonly FrontendPlugin[];
  sentenceCaseAllowlist?: readonly string[];
  configPathAllowlist?: readonly string[];
  /** Settings page descriptors; each one's group must match its route's IA section. */
  settingsPages?: readonly SettingsPagePlacement[];
}): IaGap[] {
  const gaps: IaGap[] = [];
  const registered: AppRoute[] = [];
  const entries: { route: AppRoute; declaredIa: boolean; navIcon: boolean }[] =
    [];

  for (const plugin of plugins) {
    const incoming = (plugin.routes ?? []).map((route) => ({
      route: resolveAppRoute(route),
      declaredIa: route.route.ia !== undefined,
      navIcon: route.nav?.icon !== undefined,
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

  const knownRouteIds = new Set(registered.map((route) => route.id));
  const configAllowed = new Set(configPathAllowlist);
  for (const entry of entries) {
    gaps.push(
      ...auditRoutePlacement({
        ...entry,
        knownRouteIds,
        sentenceCaseAllowlist,
        configPathAllowlist: configAllowed,
      }),
    );
  }
  gaps.push(
    ...findCycles({ routes: registered }),
    ...auditSettingsGroups({ pages: settingsPages, routes: registered }),
  );
  return gaps;
}

/** The parts of a settings page descriptor the group check reads. */
export interface SettingsPagePlacement {
  pluginId: string;
  id: string;
  label: string;
  group: SettingsGroup;
}

/**
 * The settings menu groups pages by the descriptor's `group`, while
 * breadcrumbs and the sidebar follow the route's `ia.parent`. Both say where
 * the page lives, so they must agree, or the menu and the breadcrumb name
 * different sections.
 */
export function auditSettingsGroups({
  pages,
  routes,
}: {
  pages: readonly SettingsPagePlacement[];
  routes: readonly AppRoute[];
}): IaGap[] {
  const gaps: IaGap[] = [];
  for (const page of pages) {
    const path = `${SETTINGS_ROOT_PATH}/${page.id}`;
    const route = routes.find((candidate) => candidate.path === path);
    if (!route?.ia || !isNodePlacement(route.ia)) continue;
    const expected = SETTINGS_GROUP_META[page.group].iaNode;
    if (route.ia.parent === expected) continue;
    gaps.push({
      kind: "settings-group-mismatch",
      pluginId: page.pluginId,
      routeId: route.id,
      message: `Settings page "${page.label}" is in the "${page.group}" menu group, but its route ${path} is placed under ${route.ia.parent}. Set the same section in both.`,
    });
  }
  return gaps;
}
