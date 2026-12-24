import type {
  CapabilityCatalog,
  CapabilityCatalogEntry,
  RoleDto,
} from "@checkstack/auth-common";
import { effectiveOf } from "./capability-matrix.logic";

function entry(
  partial: Pick<CapabilityCatalogEntry, "id" | "title" | "level"> &
    Partial<CapabilityCatalogEntry>,
): CapabilityCatalogEntry {
  const [pluginId = "", key = ""] = partial.id.split(".");
  return {
    key,
    pluginId,
    description: `${partial.title}.`,
    requires: [],
    publicSafe: false,
    ruleIds: [`${partial.id}.rule`],
    ...partial,
  };
}

/** A small catalog shaped like the real one, for logic and component tests. */
export const TEST_CATALOG: CapabilityCatalog = {
  levels: ["view", "operate", "edit", "admin"],
  groups: [
    {
      pluginId: "catalog",
      title: "Catalog",
      capabilities: [
        entry({
          id: "catalog.viewSystems",
          title: "View systems",
          level: "view",
          publicSafe: true,
        }),
      ],
    },
    {
      pluginId: "healthcheck",
      title: "Health checks",
      capabilities: [
        entry({
          id: "healthcheck.viewStatus",
          title: "View health status",
          level: "view",
          publicSafe: true,
          requires: ["catalog.viewSystems"],
        }),
        entry({
          id: "healthcheck.edit",
          title: "Edit health checks",
          level: "edit",
          requires: ["healthcheck.viewStatus"],
        }),
      ],
    },
    {
      pluginId: "incident",
      title: "Incidents",
      capabilities: [
        entry({
          id: "incident.view",
          title: "View incidents",
          level: "view",
          publicSafe: true,
          requires: ["catalog.viewSystems"],
        }),
        entry({
          id: "incident.respond",
          title: "Respond to incidents",
          level: "operate",
          requires: ["incident.view"],
        }),
        entry({
          id: "incident.manage",
          title: "Manage incidents",
          level: "admin",
          requires: ["incident.respond"],
        }),
      ],
    },
  ],
  presets: [
    {
      id: "viewer",
      title: "Viewer",
      description: "See everything.",
      level: "view",
      wildcard: false,
      capabilityIds: [
        "catalog.viewSystems",
        "healthcheck.viewStatus",
        "incident.view",
      ],
    },
    {
      id: "responder",
      title: "Responder",
      description: "Act on things.",
      level: "operate",
      wildcard: false,
      capabilityIds: [
        "catalog.viewSystems",
        "healthcheck.viewStatus",
        "incident.view",
        "incident.respond",
      ],
    },
    {
      id: "editor",
      title: "Editor",
      description: "Change configuration.",
      level: "edit",
      wildcard: false,
      capabilityIds: [
        "catalog.viewSystems",
        "healthcheck.edit",
        "healthcheck.viewStatus",
        "incident.respond",
        "incident.view",
      ],
    },
    {
      id: "admin",
      title: "Admin",
      description: "Everything.",
      level: "admin",
      wildcard: true,
      capabilityIds: [
        "catalog.viewSystems",
        "healthcheck.edit",
        "healthcheck.viewStatus",
        "incident.manage",
        "incident.respond",
        "incident.view",
      ],
    },
  ],
  guestPresets: [
    {
      id: "published-pages-only",
      title: "Published pages only",
      description: "Published pages.",
      capabilityIds: ["catalog.viewSystems"],
      extraRules: [],
    },
    {
      id: "degraded-systems",
      title: "Systems and their health",
      description: "Which systems are degraded.",
      capabilityIds: ["healthcheck.viewStatus"],
      extraRules: [],
    },
    {
      id: "status-overview",
      title: "Status overview",
      description: "Everything public.",
      capabilityIds: ["healthcheck.viewStatus", "incident.view"],
      extraRules: [],
    },
  ],
};

/**
 * The same catalog with what is open to visitors by default: published status
 * pages, and public dashboards, whose permission also needs "View systems".
 */
export const VISITOR_CATALOG: CapabilityCatalog = {
  ...TEST_CATALOG,
  groups: [
    ...TEST_CATALOG.groups,
    {
      pluginId: "statuspage",
      title: "Status pages",
      capabilities: [
        entry({
          id: "statuspage.viewPublished",
          title: "View published status pages",
          level: "view",
          publicSafe: true,
          ruleIds: ["statuspage.published.read"],
        }),
      ],
    },
    {
      pluginId: "dashboards",
      title: "Dashboards",
      capabilities: [
        entry({
          id: "dashboards.viewPublished",
          title: "View public dashboards",
          level: "view",
          publicSafe: true,
          requires: ["catalog.viewSystems"],
          ruleIds: ["dashboards.published.read"],
        }),
      ],
    },
  ],
  guestPresets: [
    {
      id: "published-pages-only",
      title: "Published pages only",
      description: "Published pages.",
      capabilityIds: ["statuspage.viewPublished"],
      extraRules: ["dashboards.published.read"],
    },
    {
      id: "status-overview",
      title: "Status overview",
      description: "Everything public.",
      capabilityIds: ["incident.view", "statuspage.viewPublished", "dashboards.viewPublished"],
      extraRules: [],
    },
  ],
};

/** The raw rules a fresh instance opens to visitors. */
export const VISITOR_DEFAULTS = ["dashboards.published.read", "statuspage.published.read"];

/** The Anonymous role as the server describes it. */
export function makeVisitorRole({
  catalog = VISITOR_CATALOG,
  added = [],
  extraRules = [],
}: {
  catalog?: CapabilityCatalog;
  added?: string[];
  extraRules?: string[];
} = {}): RoleDto {
  const effective = effectiveOf({ selected: added, catalog });
  const ruleIds = catalog.groups
    .flatMap((group) => group.capabilities)
    .filter((capability) => effective.has(capability.id))
    .flatMap((capability) => capability.ruleIds);
  return makeRole({
    id: "anonymous",
    name: "Anonymous",
    kind: "anonymous",
    isAssignable: false,
    accessRules: [...new Set([...ruleIds, ...extraRules])].toSorted(),
    capabilities: { added, removed: [], effective: [...effective].toSorted() },
    extraRules,
  });
}

export function makeRole(partial: Partial<RoleDto> & { id: string; name: string }): RoleDto {
  return {
    description: null,
    accessRules: [],
    kind: "custom",
    basePreset: "none",
    capabilities: { added: [], removed: [], effective: [] },
    extraRules: [],
    isAssignable: true,
    ...partial,
  };
}
