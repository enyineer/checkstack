import type { AiGuidanceSection } from "@checkstack/ai-backend";

/**
 * How to build a good dashboard: the discover -> draft -> propose tool chain
 * and the layout conventions the UI follows. Contributed through
 * `aiGuidanceExtensionPoint`, so it is in the chat / headless prompt and the
 * MCP instructions only for principals who can use the dashboard tools.
 */
export const DASHBOARD_BUILDING_INSTRUCTION =
  "To build or change a dashboard, discover first, then draft, then propose. " +
  "1) Discover: call {{tool:dashboards.getBuildingBlocks}} for an overview of " +
  "the panel types, data sources and widgets, then call it again with " +
  "dataSourceId for each data source you use (its query schema, an example and " +
  "how to find its ids) and with visualization for any panel type whose " +
  "options you set. " +
  "Resolve the system with {{tool:catalog.listSystems}}, then find what it " +
  "actually has: checks via {{tool:healthcheck.listSystemChecks}}, metric " +
  "streams via {{tool:metricstream.listStreamsForSystem}} and metric names via " +
  "{{tool:metricstream.listMetricNames}}, log streams via " +
  "{{tool:logstream.listStreamsForSystem}}, trace streams via " +
  "{{tool:tracestream.listStreamsForSystem}}, and SLOs via " +
  "{{tool:slo.getObjectivesForSystem}}. Only chart what exists; never invent " +
  "ids or metric names. " +
  "2) Draft a layout a person can scan top to bottom: a row of 3-4 Stat panels " +
  "(w 6, h 5) with the headline numbers first (status, availability, latency, " +
  "error count), then the trends as Time series panels in pairs (w 12, h 8), " +
  "then details such as logs (w 24) or tables. Group related panels under a " +
  'Section header panel ("dashboards.section", w 24, h 2, the title is the ' +
  "heading). Give every panel a short title that says what it shows, set " +
  'units (ms, percent) and use style "bars" for counts and "line" for ' +
  "measurements. Thresholds colour a value by status: ok = up, warn = " +
  "degraded, down = down, muted = neutral (no status); colour is only for " +
  "status, so leave thresholds off for a plain measurement. Bar gauges draw " +
  "segmented bars (one flat segment per threshold band) by default. " +
  "Prefer fewer, meaningful panels over one per metric. Panels " +
  "sit on a 24-column grid, must not overlap and must fit (x + w <= 24). " +
  "3) Propose with {{tool:dashboards.propose}}. It validates the draft and " +
  "returns every problem at once; fix them all and propose again. The " +
  "operator reviews a layout picture and approves. " +
  "4) Check your work. The applied result (and {{tool:dashboards.inspect}} for any " +
  "dashboard) has a text picture of the layout and the URL to open it. If you have " +
  "browser tools and can see images, open the URL, take a screenshot once the " +
  "panels have loaded and fix what looks wrong: empty or erroring panels, unreadable " +
  "or cramped panels, ragged rows. When the browser is not signed in, open the " +
  "returned signInUrl and ask the user to sign in there themselves; never ask for or " +
  "type their password. " +
  "To edit a dashboard, find it with {{tool:dashboards.listDashboards}}, read " +
  "it with {{tool:dashboards.getDashboard}}, change the panel list and pass " +
  "dashboardId with the complete new panel list, keeping the ids of panels you " +
  "did not change. A system dashboard sets systemId once; a global " +
  "dashboard omits it and sets systemId on each query, and may use widgets " +
  "(type dashboards.widget). Home shows no dashboard by default: to show " +
  "dashboards on the start page below what needs attention, pin them. Read " +
  "the current pins with {{tool:dashboards.getHomePins}}, then pass the " +
  "complete ordered list to {{tool:dashboards.setMyHomePins}} (just for the " +
  "operator) or {{tool:dashboards.setGlobalHomePins}} (the default for everyone " +
  "who has not pinned their own); both replace the list, so keep the pins " +
  "you did not mean to remove. " +
  "Before you publish a dashboard publicly (visibility public), run " +
  "{{tool:dashboards.getPublicAccessGaps}} with the data source ids its panels " +
  "use: panels are queried as the visitor, so a data source the Anonymous role " +
  "may not use shows an empty panel to guests. The result names the missing " +
  "capability; tell the operator (a role admin grants it on the Anonymous role) " +
  "rather than granting it yourself, and drop panels that guests must not see.";

/** The tools whose availability makes the dashboard playbook relevant. */
export const DASHBOARD_BUILDING_TOOLS = [
  "dashboards.propose",
  "dashboards.getBuildingBlocks",
];

/** Guidance sections the dashboards plugin contributes. */
export function buildDashboardsGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "building-dashboards",
      title: "Building dashboards",
      body: DASHBOARD_BUILDING_INSTRUCTION,
      tools: DASHBOARD_BUILDING_TOOLS,
    },
  ];
}
