/**
 * Canonical sidebar sections. Plugins set `nav.group` to one of these so the
 * sidebar stays organised by what the user is trying to do, rather than by
 * which plugin owns the page. `NavEntry.group` is still a plain string, so a
 * third-party plugin may use its own section; unknown groups are appended after
 * the canonical ones, alphabetically.
 */
export const NavGroups = {
  /** What you watch: the catalog, health checks, SLOs, the dependency map. */
  monitoring: "Monitoring",
  /** How you react and communicate: incidents, maintenances, status pages. */
  response: "Response",
  /** Raw signal ingestion: log / metric / trace streams and their sources. */
  telemetry: "Telemetry",
  /** Automations and the AI assistant (plus its memory and skills). */
  automation: "Automation & AI",
  /** Personal and access settings: notifications, teams, auth, secrets. */
  settings: "Settings",
  /** Platform administration: infrastructure, integrations, plugins, satellites. */
  platform: "Platform",
  /** Developer tooling and reference: scripts, API docs, kind registry. */
  developer: "Developer",
} as const;

export type NavGroupName = (typeof NavGroups)[keyof typeof NavGroups];

/** Display order of the canonical sections in the sidebar. */
export const NAV_GROUP_ORDER: readonly string[] = [
  NavGroups.monitoring,
  NavGroups.response,
  NavGroups.telemetry,
  NavGroups.automation,
  NavGroups.settings,
  NavGroups.platform,
  NavGroups.developer,
];

/**
 * Admin-only sections that start collapsed until the user expands them, so the
 * everyday sections are what a first-time user sees. A collapsed section still
 * expands automatically while one of its pages is open.
 */
export const NAV_GROUPS_COLLAPSED_BY_DEFAULT: readonly string[] = [
  NavGroups.platform,
  NavGroups.developer,
];
