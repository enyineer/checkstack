/**
 * The ten review areas of the visual QA set (reviewers split the work by
 * letter) and the rule that puts a page or state into one of them.
 */
export const AREAS = {
  A: "A-home-problems-incidents-maintenance",
  B: "B-catalog-dependencies-slo-anomaly",
  C: "C-health-checks-and-editors",
  D: "D-logs-metrics-traces-dashboards-explorer",
  E: "E-status-pages-wall-embeds-backstage",
  F: "F-automation-integrations-notifications",
  G: "G-oncall-voice-ai-assistant",
  H: "H-settings-auth-teams-secrets-platform-satellites",
  I: "I-shell-navigation-signin-onboarding-tour",
  J: "J-storybook",
} as const;

export type AreaLetter = keyof typeof AREAS;

const RULES: readonly [RegExp, AreaLetter][] = [
  [/^\/(triage\/wall|statuspage|status-pages|dashboards\/public)/, "E"],
  [/^\/settings\/(wall-links|embeds|backstage)/, "E"],
  [/^\/auth\//, "I"],
  [/^\/(oncall|assistant|automations\/assistant)/, "G"],
  [/^\/settings\/(voice|ai)/, "G"],
  [/^\/(problems|incidents|maintenance)/, "A"],
  [/^\/settings\/(problems|announcements)/, "A"],
  [/^\/(systems|slos|anomalies)/, "B"],
  [/^\/(health-checks|monitors)/, "C"],
  [/^\/settings\/(health-checks)/, "C"],
  [/^\/(signals|explore|dashboards)/, "D"],
  [/^\/settings\/telemetry/, "D"],
  [/^\/(automations|notifications)/, "F"],
  [/^\/settings\/(automations|integrations|notifications|notification-routing)/, "F"],
  [/^\/settings/, "H"],
  [/^\/$/, "A"],
];

/** Area of a route (an explicit `area` letter on the entry wins). */
export function areaOf({ route, name }: { route: string; name: string }): AreaLetter {
  if (/^(overlay|tour|boot|shell|nav)-/.test(name)) return "I";
  const path = route.split(/[?#]/)[0] ?? route;
  for (const [re, area] of RULES) if (re.test(path)) return area;
  return "I";
}
