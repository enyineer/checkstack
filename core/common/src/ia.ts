/**
 * Information architecture (IA) of the Checkstack app, as data.
 *
 * Every frontend route declares WHERE it sits in the app (`RouteSpec.ia`, see
 * `./routes.ts`). The sidebar, breadcrumbs, the command palette, backend links
 * and the `check:ia` CI guard all read this ONE declaration, so the IA cannot
 * drift between surfaces. Pure data, no React: `*-common` packages and backends
 * may import it.
 *
 * Level-1 nodes are platform constants. A plugin attaches its routes to a node
 * (or to another route); it can never add a level-1 node of its own.
 */

/** Every IA node a route may attach to. Level-1 nodes plus the settings sections. */
export const IaNodes = {
  home: "home",
  systems: "systems",
  monitors: "monitors",
  incidents: "incidents",
  explore: "explore",
  automations: "automations",
  settings: "settings",
  settingsPersonal: "settings.personal",
  settingsOrganization: "settings.organization",
  settingsPlatform: "settings.platform",
} as const;

export type IaNodeId = (typeof IaNodes)[keyof typeof IaNodes];

/** A level-1 entry of the sidebar: its label and the page it opens. */
export interface IaLevel1Node {
  id: IaNodeId;
  label: string;
  /** Path of the node's landing page. */
  landing: string;
}

/**
 * Level-1 order (sidebar, top to bottom) and the landing route each node opens.
 * Settings is level-1 too but sits apart at the bottom of the sidebar, so it is
 * listed separately in {@link IA_SETTINGS}.
 */
export const IA_LEVEL1: readonly IaLevel1Node[] = [
  { id: IaNodes.home, label: "Home", landing: "/" },
  { id: IaNodes.systems, label: "Systems", landing: "/systems" },
  { id: IaNodes.monitors, label: "Monitors", landing: "/monitors" },
  { id: IaNodes.incidents, label: "Incidents", landing: "/incidents" },
  { id: IaNodes.explore, label: "Explore", landing: "/explore" },
  { id: IaNodes.automations, label: "Automations", landing: "/automations" },
];

/** The Settings level-1 node (rendered at the bottom of the sidebar). */
export const IA_SETTINGS: IaLevel1Node = {
  id: IaNodes.settings,
  label: "Settings",
  landing: "/settings",
};

/** A settings section: a group of settings pages with the audience it serves. */
export interface IaSettingsSection {
  id: IaNodeId;
  label: string;
  /** Who the section is for, shown next to its heading. */
  audience: "you" | "managers" | "admins";
}

/** The three settings sections, in display order. Their parent is `settings`. */
export const IA_SETTINGS_SECTIONS: readonly IaSettingsSection[] = [
  { id: IaNodes.settingsPersonal, label: "Personal", audience: "you" },
  {
    id: IaNodes.settingsOrganization,
    label: "Organization",
    audience: "managers",
  },
  { id: IaNodes.settingsPlatform, label: "Platform", audience: "admins" },
];

/** A searchable sub-feature (tab, section) of a page. */
export interface IaSection {
  /** URL segment or `?tab=` value; stable. */
  id: string;
  label: string;
  keywords?: readonly string[];
}

/**
 * Where a route sits in the IA. Exactly one of three shapes:
 *  - `parent`: the route is a page under an IA node (a level-1 node or a
 *    settings section). `listed` (default true) shows it as a child entry in
 *    the sidebar / settings nav.
 *  - `parentRoute`: the route is a child page of another route (a detail or
 *    create page). Its breadcrumb runs through that route. Never listed.
 *  - `exempt`: the route is outside the app IA (public pages, sign-in flows).
 */
export type IaPlacement =
  | {
      /** A level-1 node or a settings section. */
      parent: IaNodeId;
      /** Glossary name, sentence case. Used by breadcrumbs, nav and palette. */
      label: string;
      /** Order among siblings (lower first, default 0). */
      order?: number;
      /** Shown as a child entry (sidebar or settings nav). Default true. */
      listed?: boolean;
      /** Palette and settings-search synonyms. */
      keywords?: readonly string[];
      /** Searchable sub-features (tabs) of this page. */
      sections?: readonly IaSection[];
    }
  | {
      /** Qualified route id of the parent page, e.g. `"catalog.home"`. */
      parentRoute: string;
      /** Static label; a page may override it at runtime. */
      label: string;
      keywords?: readonly string[];
      sections?: readonly IaSection[];
    }
  | {
      exempt: "public" | "auth-flow";
      /** Why the route is outside the app IA. */
      reason: string;
    };

/** The node-parent shape of {@link IaPlacement}. */
export type IaNodePlacement = Extract<IaPlacement, { parent: IaNodeId }>;
/** The route-parent shape of {@link IaPlacement}. */
export type IaRoutePlacement = Extract<IaPlacement, { parentRoute: string }>;
/** The exempt shape of {@link IaPlacement}. */
export type IaExemptPlacement = Extract<IaPlacement, { exempt: string }>;

const NODE_IDS: ReadonlySet<string> = new Set(Object.values(IaNodes));

/** True when `value` is a known IA node id. */
export function isIaNodeId(value: string): value is IaNodeId {
  return NODE_IDS.has(value);
}

export function isNodePlacement(
  ia: IaPlacement | undefined,
): ia is IaNodePlacement {
  return ia !== undefined && "parent" in ia;
}

export function isRoutePlacement(
  ia: IaPlacement | undefined,
): ia is IaRoutePlacement {
  return ia !== undefined && "parentRoute" in ia;
}

export function isExemptPlacement(
  ia: IaPlacement | undefined,
): ia is IaExemptPlacement {
  return ia !== undefined && "exempt" in ia;
}

/** Label of a node (level-1, Settings, or a settings section). */
export function iaNodeLabel(id: IaNodeId): string {
  if (id === IA_SETTINGS.id) return IA_SETTINGS.label;
  const level1 = IA_LEVEL1.find((n) => n.id === id);
  if (level1) return level1.label;
  const section = IA_SETTINGS_SECTIONS.find((s) => s.id === id);
  return section?.label ?? id;
}

/** Parent node of a node: settings sections sit under `settings`; others are roots. */
export function iaNodeParent(id: IaNodeId): IaNodeId | undefined {
  return IA_SETTINGS_SECTIONS.some((s) => s.id === id)
    ? IaNodes.settings
    : undefined;
}

/** Landing path of a node, when it has one (settings sections do not). */
export function iaNodeLanding(id: IaNodeId): string | undefined {
  if (id === IA_SETTINGS.id) return IA_SETTINGS.landing;
  return IA_LEVEL1.find((n) => n.id === id)?.landing;
}

/**
 * Flat URL nouns reserved for core plugins (binding decision D1a).
 *
 * A plugin mounts its routes at `/${pluginId}` by default; plugin ids are
 * unique, so default mounts never collide. Only the plugins listed here may
 * mount at (or under) a flat noun; any other `mount` is rejected by
 * `createRoutes` and by `check:ia`. The FIRST id of each list owns the noun;
 * the others are core plugins that place pages under the owner's URL (e.g.
 * health check pages under `/systems/:systemId/...`). Collisions between
 * co-mounted plugins are caught by the frontend registry (duplicate path) and
 * by `check:ia`.
 */
export const RESERVED_MOUNTS: Readonly<Record<string, readonly string[]>> = {
  "/systems": ["catalog", "dependency", "healthcheck", "incident", "maintenance"],
  "/monitors": [],
  "/health-checks": ["healthcheck"],
  "/slos": ["slo"],
  "/anomalies": ["anomaly"],
  "/incidents": ["incident"],
  "/maintenance": ["maintenance"],
  "/status-pages": ["statuspage"],
  "/explore": [],
  "/dashboards": ["dashboards"],
  "/signals": ["telemetry", "logstream", "metricstream", "tracestream"],
  "/automations": ["automation", "ai"],
  "/assistant": ["ai"],
  "/notifications": ["notification"],
  "/settings": [
    "about",
    "announcement",
    "api-docs",
    "auth",
    "gitops",
    "integration",
    "logstream",
    "metricstream",
    "navigation",
    "notification",
    "pluginmanager",
    "queue",
    "satellite",
    "script-packages",
    "secrets",
    "telemetry",
    "theme",
    "tracestream",
    "triage",
    "usage-reporting",
  ],
};

/** First path segment of an absolute path, with its leading slash (`/a/b` -> `/a`). */
function firstSegment(path: string): string {
  const [, segment = ""] = path.split("/");
  return `/${segment}`;
}

/**
 * Why `mount` is not allowed for `pluginId`, or undefined when it is.
 * Allowed: the default `/${pluginId}` (or a path under it), or a path under a
 * {@link RESERVED_MOUNTS} noun that lists `pluginId`.
 */
export function mountViolation({
  pluginId,
  mount,
}: {
  pluginId: string;
  mount: string;
}): string | undefined {
  if (!mount.startsWith("/")) {
    return `mount "${mount}" must be an absolute path starting with "/"`;
  }
  if (mount.length > 1 && mount.endsWith("/")) {
    return `mount "${mount}" must not end with "/"`;
  }
  const head = firstSegment(mount);
  const owners = RESERVED_MOUNTS[head];
  if (owners !== undefined) {
    // A reserved noun wins even over a plugin whose id happens to equal it.
    return owners.includes(pluginId)
      ? undefined
      : `plugin "${pluginId}" may not mount under the reserved noun "${head}" (reserved for: ${owners.join(", ") || "the shell"})`;
  }
  if (head === `/${pluginId}`) return undefined;
  return `plugin "${pluginId}" may not mount at "${mount}": only its default "/${pluginId}" or a reserved noun listed for it in RESERVED_MOUNTS (core/common/src/ia.ts)`;
}
