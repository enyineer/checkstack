import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import { Glob } from "bun";
import path from "node:path";
import pg from "pg";
import type { Page } from "@playwright/test";
import { signInSession } from "../seed/client.ts";
import { FIXTURE_NOW, LIVE_CHECKS, LIVE_SYSTEM } from "../seed/qa-live.ts";
import { startFixture } from "../seed/qa-fixture.ts";
import { ensureQaExtras } from "./qa-extras.ts";
import { dialogEntries } from "./qa-dialogs.ts";
import { AREAS, areaOf } from "./qa-areas.ts";
import { flowEntries } from "./qa-flows.ts";
import { crawl } from "./qa-crawl.ts";
import { KNOWN_UNREACHABLE_DIALOGS, dialogCoverage, loadInventory, routeCoverage, writeCoverage, writeIssues, writeManifest, type Inventory } from "./qa-report.ts";
import { captureTour, stateEntries } from "./qa-states.ts";
import { createRunner, QA_OUT_DIR, type QaEntry, type ShotRecord, type Variant } from "./qa-shoot.ts";

/** Pages that keep their own variant list (the shortcut dialog only exists on desktop). */
const FIXED_VARIANTS = new Set(["overlay-keyboard-shortcuts", "overlay-sidebar-collapsed", "overlay-tour"]);

/** The 20 most used pages are also shot at 320, 768 and 1024 px. */
const WIDE_PAGES = new Set([
  "home", "problems-list", "systems-table", "system-hub-overview", "system-tab-checks", "health-checks-index", "health-check-edit", "incidents",
  "incident-active", "maintenance", "slos", "slo-detail", "anomalies-detected", "signals", "dashboard-view", "status-pages", "automations",
  "oncall-schedules", "settings-integrations", "access", "secrets", "settings-notifications", "assistant", "status-page-public", "notifications-inbox",
]);

/** Editors, lists and forms: also at 320 px, the narrowest phone the app supports. */
const NARROW_PAGES = /^(.*-(new|edit|builder|editor|setup)|groups|environments|status-pages|dashboards|monitors-index|health-checks-runs|health-check-runs|maintenance.*|incident-.*|oncall-.*|automation.*|voice-.*|notifications-inbox|access-.*|settings-(satellites|script-packages|telemetry.*|wall-links|notification.*|health-checks|problems)|sign-in.*|api-tokens|profile.*|announcements|backstage-.*|gitops.*|plugins.*|outbound-proxy.*|storage.*|secret.*|queue-and-cache|anomalies-rules|systems-(grouped|configure|new)|system-tab-(problems|slos|incidents|dependencies|settings)|status-page-public.*|assistant-.*|explore|signals-.*|log-stream|metric-stream|trace-stream|dependency-map|appearance|embeds|findability.*|usage-reporting|updates)$/;

/** Every page: desktop, phone, dark (desktop); editors and lists also 320; with SHOTS_QA_TABLET=1 the most used also 768/1024. */
function expandVariants(e: QaEntry): readonly Variant[] {
  if (FIXED_VARIANTS.has(e.name)) return e.variants ?? ["desktop"];
  const base = new Set<Variant>(["desktop", "phone", "dark", ...(e.variants ?? [])]);
  if (WIDE_PAGES.has(e.name) || (e.name && NARROW_PAGES.test(e.name))) base.add("w320");
  if (process.env.SHOTS_QA_TABLET === "1" && WIDE_PAGES.has(e.name)) for (const w of ["w768", "w1024"] as const) base.add(w);
  return [...base];
}

/**
 * Pre-1.0 visual QA inventory: every route the frontend registers, populated,
 * in desktop / phone (and dark for representative pages). Ids are looked up in
 * the database by name, so this runs against any instance seeded with
 * `SHOTS_SET=qa` (also a held one: `bun src/qa-capture-cli.ts`).
 */



const clickText = (name: string | RegExp) => async (page: Page) => {
  // Single-choice segmented controls are radios, everything else a button.
  await page.getByRole("button", { name }).or(page.getByRole("radio", { name })).first().click({ timeout: 8000 });
  await page.waitForTimeout(600);
};

/** Removes the wall links that an earlier capture run made in the throwaway database. */
async function dropRunWallLinks({ databaseUrl }: { databaseUrl: string }): Promise<void> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    await pool.query("DELETE FROM plugin_triage.triage_wall_links WHERE name IN ('QA home wall', 'QA dashboard wall')");
  } finally {
    await pool.end();
  }
}

export async function lookups({ databaseUrl }: { databaseUrl: string }) {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const rows = async (sql: string): Promise<Record<string, string>[]> =>
    await pool.query(sql).then((r) => r.rows as Record<string, string>[]);
  const one = async (sql: string): Promise<string | undefined> => {
    try {
      const r = await rows(sql);
      const row = r[0];
      return row ? Object.values(row)[0] : undefined;
    } catch {
      return undefined;
    }
  };
  const ids = {
    system: await one(`select id from plugin_catalog.systems where name='checkout-api'`),
    payments: await one(`select id from plugin_catalog.systems where name='payments-service'`),
    emptySystem: await one(`select id from plugin_catalog.systems where name='Ledger service'`),
    env: await one(`select id from plugin_catalog.environments order by name limit 1`),
    group: await one(`select id from plugin_catalog.groups limit 1`),
    check: await one(`select c.id from plugin_healthcheck.health_check_configurations c join plugin_healthcheck.system_health_checks s on s.configuration_id=c.id join plugin_catalog.systems y on y.id=s.system_id where y.name='checkout-api' limit 1`),
    run: undefined as string | undefined,
    failedRun: undefined as string | undefined,
    incidentActive: await one(`select id from plugin_incident.incidents where status<>'resolved' order by (title like 'Checkout%') desc limit 1`),
    incidentResolved: await one(`select id from plugin_incident.incidents where status='resolved' limit 1`),
    maintenance: await one(`select id from plugin_maintenance.maintenances order by start_at limit 1`),
    /** One that the first status page shows. */
    publicMaintenance: await one(`select id from plugin_maintenance.maintenances where title='Payment provider switch' limit 1`),
    slo: await one(`select id from plugin_slo.slo_objectives limit 1`),
    openCheckProblem: await one(`select p.id from plugin_problems.problems p join plugin_catalog.systems s on s.id=p.system_id where s.name='checkout-api' and p.kind_id='healthcheck.check-failing' and p.state='open' order by p.opened_at desc limit 1`),
    dashboard: await one(`select id from plugin_dashboards.dashboards limit 1`),
    publicDashboard: await one(`select id from plugin_dashboards.dashboards where visibility='public' limit 1`),
    statusPage: await one(`select id from plugin_statuspage.status_pages limit 1`),
    statusSlug: await one(`select slug from plugin_statuspage.status_pages limit 1`),
    schedule: await one(`select id from plugin_oncall.schedules order by name limit 1`),
    scheduleWithOverride: await one(`select schedule_id from plugin_oncall.schedule_overrides limit 1`),
    policy: await one(`select id from plugin_oncall.escalation_policies order by name limit 1`),
    page: await one(`select id from plugin_oncall.pages order by opened_at desc limit 1`),
    flow: await one(`select id from plugin_voice.call_flows limit 1`),
    source: await one(`select id from plugin_telemetry.telemetry_sources limit 1`),
    gitops: await one(`select id from plugin_gitops.providers limit 1`),
    automation: await one(`select id from plugin_automation.automations order by name limit 1`),
    automationRun: await one(`select id from plugin_automation.automation_runs order by started_at desc limit 1`),
    automationWithRun: await one(`select automation_id from plugin_automation.automation_runs order by started_at desc limit 1`),
    role: await one(`select id from plugin_auth.role where is_system=false limit 1`),
    team: await one(`select id from plugin_auth.team order by name limit 1`),
    logStream: await one(`select id from plugin_logstream.log_streams limit 1`),
    metricStream: await one(`select id from plugin_metricstream.metric_streams limit 1`),
    traceStream: await one(`select id from plugin_tracestream.trace_streams limit 1`),
    announcement: await one(`select id from plugin_announcement.announcements limit 1`),
    teamChannel: await one(`select id from plugin_notification.notification_team_channels limit 1`),
    teamChannelTeam: await one(`select team_id from plugin_notification.notification_team_channels limit 1`),
    jiraConnection: undefined as string | undefined,
    browserCheck: await one(`select id from plugin_healthcheck.health_check_configurations where strategy_id like '%browser%' limit 1`),
    liveSystem: await one(`select id from plugin_catalog.systems where name='${LIVE_SYSTEM}'`),
    liveHttp: await one(`select id from plugin_healthcheck.health_check_configurations where name='${LIVE_CHECKS.http}'`),
    liveSteps: await one(`select id from plugin_healthcheck.health_check_configurations where name='${LIVE_CHECKS.steps}'`),
    liveDown: await one(`select id from plugin_healthcheck.health_check_configurations where name='${LIVE_CHECKS.down}'`),
    liveBrowser: await one(`select id from plugin_healthcheck.health_check_configurations where name='${LIVE_CHECKS.browser}'`),
    pushCheck: await one(`select id from plugin_healthcheck.health_check_configurations where strategy_id like '%push%' limit 1`),
    skill: await one(`select id from plugin_ai.ai_skill limit 1`),
    secret: await one(String.raw`select name from "plugin_secrets-backend-local".secrets where name not like '\_\_internal\_\_:%' order by name limit 1`),
  };
  if (ids.check && ids.system) {
    ids.run = await one(`select id from plugin_healthcheck.health_check_runs where configuration_id='${ids.check}' and system_id='${ids.system}' order by timestamp desc limit 1`);
    ids.failedRun = await one(`select id from plugin_healthcheck.health_check_runs where configuration_id='${ids.check}' and system_id='${ids.system}' and status='unhealthy' order by timestamp desc limit 1`);
  }
  const problems = await rows(`select id, kind_id, state from plugin_problems.problems order by opened_at desc`).catch(() => []);
  const strategies = await rows(`select distinct strategy_id from plugin_healthcheck.health_check_configurations`).catch(() => []);
  const checks = await rows(`select id from plugin_healthcheck.health_check_configurations order by name`).catch(() => []);
  const integrationProviders = ["integration-jira.jira", "integration-teams.teams", "integration-webex.webex", "oncall-goalert.goalert", "ai.openai-compatible"];
  const systemIds = await rows(`select id from plugin_catalog.systems order by (name like 'Bulk%'), name limit 14`).then((r) => r.map((x) => x.id as string)).catch((): string[] => []);
  const incidentsAll = await rows(`select id from plugin_incident.incidents`).catch(() => []);
  await pool.end();
  return { ids, problems, strategies, checks, integrationProviders, incidentsAll, systemIds };
}

type Maybe = string | undefined;

export function build(refs: Awaited<ReturnType<typeof lookups>>, wall: { dashboard?: string; home?: string }): {
  entries: QaEntry[];
  skipped: string[];
} {
  const { ids: i } = refs;
  const skipped: string[] = [];
  const entries: QaEntry[] = [];
  const add = (e: QaEntry, deps: Maybe[] = []) => {
    if (deps.includes(undefined)) {
      skipped.push(`${e.area}/${e.name}: seeded record missing`);
      return;
    }
    const area = AREAS[areaOf({ route: e.route, name: e.name })];
    entries.push({ ...e, area, variants: expandVariants(e) });
  };
  const D = ["desktop", "phone", "dark"] as const;
  void D;

  // ---- 01 home, triage, problems --------------------------------------------
  add({ area: "", name: "home", route: "/", state: "Home with needs-attention triage", variants: D });
  add({ area: "", name: "home-all-scope", route: "/?scope=all", state: "Home, scope = all systems" });
  add({ area: "", name: "problems-list", route: "/problems", state: "Problems list (open)", variants: D });
  add({ area: "", name: "problems-list-all", route: "/problems?state=all", state: "Problems list, all states" });
  const byKind = new Map<string, { id: string; state: string }>();
  for (const p of refs.problems) {
    const k = `${p.kind_id}/${p.state}`;
    if (!byKind.has(k)) byKind.set(k, { id: p.id as string, state: p.state as string });
  }
  let n = 0;
  for (const [k, p] of byKind) {
    n++;
    if (n > 24) break;
    add({ area: "", name: `problem-detail-${k.replaceAll(/[^a-z0-9]+/gi, "-")}`, route: `/problems/${p.id}`, state: `Problem detail: ${k}`, variants: n === 1 ? D : ["desktop", "phone"] });
  }
  add({ area: "", name: "notifications-inbox", route: "/notifications", state: "Notification inbox" });
  add({ area: "", name: "wall-no-token", route: "/triage/wall", state: "Wall screen opened without a link token", who: "anon" });
  add({ area: "", name: "wall-home", route: `/triage/wall#${encodeURIComponent(wall.home ?? "")}`, state: "Home wall opened from a wall link (anonymous, kiosk)", who: "anon", variants: ["desktop", "phone", "dark"] }, [wall.home]);
  add({ area: "", name: "wall-dashboard", route: `/triage/wall#${encodeURIComponent(wall.dashboard ?? "")}`, state: "Dashboard wall opened from a wall link (anonymous, kiosk)", who: "anon" }, [wall.dashboard]);
  add({ area: "", name: "settings-problems", route: "/settings/problems", state: "Problems settings" });
  add({ area: "", name: "settings-wall-links", route: "/settings/wall-links", state: "Wall links" });
  add({ area: "", name: "home-limited-user", route: "/", state: "Home as a team-scoped responder", who: "limited" });

  // ---- 02 catalog ------------------------------------------------------------
  add({ area: "", name: "systems-table", route: "/systems", state: "Systems, table view", variants: D });
  add({ area: "", name: "systems-grouped", route: "/systems", state: "Systems, grouped view", pre: clickText(/^Grouped$/) });
  add({ area: "", name: "systems-preview-drawer", route: "/systems", state: "System preview drawer open", pre: async (p) => { await p.getByRole("button", { name: /^Preview checkout-api/ }).first().click(); await p.waitForTimeout(1200); } });
  add({ area: "", name: "systems-configure", route: "/systems", state: "Systems > Edit list", pre: clickText(/^Edit list$/) });
  add({ area: "", name: "systems-new", route: "/systems/new", state: "New system form (empty)" });
  add({ area: "", name: "groups", route: "/systems/groups", state: "Groups" });
  add({ area: "", name: "environments", route: "/systems/environments", state: "Environments" });
  add({ area: "", name: "environment-new", route: "/systems/environments/new", state: "New environment form" });
  add({ area: "", name: "environment-edit", route: `/systems/environments/${i.env}`, state: "Edit environment" }, [i.env]);
  add({ area: "", name: "dependency-map", route: "/systems/map", state: "Dependency map", variants: D });
  add({ area: "", name: "system-hub-overview", route: `/systems/${i.system}`, state: "System hub: checkout-api overview (failing, incidents, SLO)", variants: D }, [i.system]);
  add({ area: "", name: "system-hub-payments", route: `/systems/${i.payments}`, state: "System hub: payments-service" }, [i.payments]);
  add({ area: "", name: "system-hub-empty", route: `/systems/${i.emptySystem}`, state: "System hub: system with no checks" }, [i.emptySystem]);
  add({ area: "", name: "system-hub-limited", route: `/systems/${i.system}`, state: "System hub as team-scoped responder", who: "limited" }, [i.system]);
  add({ area: "", name: "system-actions-menu", route: `/systems/${i.system}`, state: "System hub: actions menu open", pre: async (p) => { await p.getByRole("button", { name: /actions|more/i }).first().click({ timeout: 6000 }); await p.waitForTimeout(500); } }, [i.system]);

  for (const tab of ["problems", "checks", "slos", "incidents", "anomalies", "signals", "dependencies", "dashboards", "automations", "settings"]) {
    add({ area: "", name: `system-tab-${tab}`, route: `/systems/${i.system}/${tab}`, state: `System hub tab ${tab} (checkout-api)`, variants: tab === "checks" || tab === "problems" ? D : ["desktop", "phone"] }, [i.system]);
  }
  for (const tab of ["problems", "checks", "slos", "incidents", "signals", "dependencies", "settings"]) {
    add({ area: "", name: `system-tab-empty-${tab}`, route: `/systems/${i.emptySystem}/${tab}`, state: `System hub tab ${tab} on a system with no checks (empty state)`, variants: ["desktop"] }, [i.emptySystem]);
  }

  // ---- 03 health checks ------------------------------------------------------
  add({ area: "", name: "monitors-index", route: "/monitors", state: "Monitors index", variants: D });
  add({ area: "", name: "health-checks-index", route: "/health-checks", state: "Health checks list (many strategies)", variants: D });
  add({ area: "", name: "health-checks-runs", route: "/health-checks/runs", state: "All runs" });
  add({ area: "", name: "health-check-new", route: "/health-checks/new", state: "New health check (empty editor)" });
  add({ area: "", name: "health-check-edit", route: `/health-checks/${i.check}`, state: "Health check editor (HTTP, filled)", variants: D }, [i.check]);
  add({ area: "", name: "health-check-runs", route: `/health-checks/${i.check}/runs`, state: "Runs of one check" }, [i.check]);
  add({ area: "", name: "health-check-system-history", route: `/health-checks/${i.check}/systems/${i.system}`, state: "Run history of a check on a system" }, [i.check, i.system]);
  add({ area: "", name: "health-check-run-healthy", route: `/health-checks/${i.check}/systems/${i.system}/runs/${i.run}`, state: "Run detail (latest)" }, [i.check, i.system, i.run]);
  add({ area: "", name: "health-check-run-failed", route: `/health-checks/${i.check}/systems/${i.system}/runs/${i.failedRun}`, state: "Run detail (failed run)" }, [i.check, i.system, i.failedRun]);
  for (const [idx, c] of refs.checks.slice(0, 14).entries()) {
    add({ area: "", name: `health-check-editor-${String(idx + 1).padStart(2, "0")}`, route: `/health-checks/${c.id}`, state: `Editor of seeded check #${idx + 1} (strategy variety)`, variants: ["desktop"] });
  }
  add({ area: "", name: "settings-health-checks", route: "/settings/health-checks", state: "Health check platform defaults" });
  add({ area: "", name: "settings-satellites", route: "/settings/satellites", state: "Satellites (one online, one offline)" });
  add({ area: "", name: "settings-script-packages", route: "/settings/script-packages", state: "Script packages", variants: D });
  add({ area: "", name: "settings-script-packages-sandbox", route: "/settings/script-packages/sandbox", state: "Script safety" });

  // ---- 04 signals / anomaly / slo / telemetry ------------------------------------
  add({ area: "", name: "explore", route: "/explore", state: "Explore landing" });
  add({ area: "", name: "signals", route: "/signals", state: "Signals overview", variants: D });
  for (const kind of ["logs", "metrics", "traces"]) {
    add({ area: "", name: `signals-${kind}`, route: `/signals/${kind}`, state: `Signals: ${kind}` });
  }
  add({ area: "", name: "log-stream", route: `/signals/logs/streams/${i.logStream}`, state: "Log stream detail", variants: D }, [i.logStream]);
  add({ area: "", name: "metric-stream", route: `/signals/metrics/streams/${i.metricStream}`, state: "Metric stream detail" }, [i.metricStream]);
  add({ area: "", name: "trace-stream", route: `/signals/traces/streams/${i.traceStream}`, state: "Trace stream detail" }, [i.traceStream]);
  add({ area: "", name: "dashboards-explore", route: "/dashboards/explore", state: "Query explorer" });
  add({ area: "", name: "anomalies-detected", route: "/anomalies", state: "Anomalies (detected)", variants: D });
  add({ area: "", name: "anomalies-rules", route: "/anomalies", state: "Anomalies rules tab", pre: async (p) => { await p.getByRole("tab", { name: /^Settings/ }).first().click({ timeout: 8000 }); await p.waitForTimeout(600); } });
  add({ area: "", name: "slos", route: "/slos", state: "SLO overview", variants: D });
  add({ area: "", name: "slo-detail", route: `/slos/${i.slo}`, state: "SLO detail", variants: D }, [i.slo]);
  add({ area: "", name: "slo-edit", route: `/slos/${i.slo}/edit`, state: "Edit SLO" }, [i.slo]);
  add({ area: "", name: "slo-new", route: "/slos/new", state: "New SLO (empty)" });
  add({ area: "", name: "settings-telemetry", route: "/settings/telemetry", state: "Telemetry sources" });
  add({ area: "", name: "settings-telemetry-logs", route: "/settings/telemetry/log-streams", state: "Log streams admin" });
  add({ area: "", name: "settings-telemetry-metrics", route: "/settings/telemetry/metric-streams", state: "Metric streams admin" });
  add({ area: "", name: "settings-telemetry-traces", route: "/settings/telemetry/trace-streams", state: "Trace streams admin" });
  add({ area: "", name: "telemetry-source-new", route: "/settings/telemetry/source/new", state: "New telemetry source" });
  add({ area: "", name: "telemetry-source-edit", route: `/settings/telemetry/source/${i.source}`, state: "Edit telemetry source" }, [i.source]);

  // ---- 05 incidents / maintenance / status pages / dashboards --------------------
  add({ area: "", name: "incidents", route: "/incidents", state: "Incidents list", variants: D });
  add({ area: "", name: "incident-active", route: `/incidents/${i.incidentActive}`, state: "Active incident timeline", variants: D }, [i.incidentActive]);
  add({ area: "", name: "incident-resolved", route: `/incidents/${i.incidentResolved}`, state: "Resolved incident" }, [i.incidentResolved]);
  add({ area: "", name: "incident-edit", route: `/incidents/${i.incidentActive}/edit`, state: "Edit incident" }, [i.incidentActive]);
  add({ area: "", name: "incident-new", route: "/incidents/new", state: "Report incident (empty)" });
  add({ area: "", name: "maintenance", route: "/maintenance", state: "Maintenance list" });
  add({ area: "", name: "maintenance-detail", route: `/maintenance/${i.maintenance}`, state: "Maintenance window detail" }, [i.maintenance]);
  add({ area: "", name: "maintenance-edit", route: `/maintenance/${i.maintenance}/edit`, state: "Edit maintenance" }, [i.maintenance]);
  add({ area: "", name: "maintenance-new", route: "/maintenance/new", state: "Schedule maintenance (empty)" });
  add({ area: "", name: "status-pages", route: "/status-pages", state: "Status pages list" });
  add({ area: "", name: "status-page-builder", route: `/status-pages/${i.statusPage}`, state: "Status page builder", variants: D }, [i.statusPage]);
  add({ area: "", name: "status-page-new", route: "/status-pages/new", state: "New status page" });
  add({ area: "", name: "status-page-public", route: `/statuspage/view/${i.statusSlug}`, state: "Public status page (anonymous)", who: "anon", variants: D }, [i.statusSlug]);
  add({ area: "", name: "status-page-public-incident", route: `/statuspage/view/${i.statusSlug}/incident/${i.incidentActive}`, state: "Public status page incident", who: "anon" }, [i.statusSlug, i.incidentActive]);
  add({ area: "", name: "status-page-public-maintenance", route: `/statuspage/view/${i.statusSlug}/maintenance/${i.publicMaintenance}`, state: "Public status page maintenance", who: "anon" }, [i.statusSlug, i.publicMaintenance]);
  add({ area: "", name: "dashboards", route: "/dashboards", state: "Dashboards list" });
  add({ area: "", name: "dashboard-view", route: `/dashboards/${i.dashboard}`, state: "Dashboard (populated panels)", variants: D }, [i.dashboard]);
  add({ area: "", name: "dashboard-public", route: `/dashboards/public/${i.publicDashboard}`, state: "Public dashboard route", who: "anon" }, [i.publicDashboard]);

  // ---- 06 automation / integrations / notifications ---------------------------------
  add({ area: "", name: "automations", route: "/automations", state: "Automations list", variants: D });
  add({ area: "", name: "automations-templates", route: "/automations/templates", state: "Automation templates" });
  add({ area: "", name: "automations-new", route: "/automations/new/blank", state: "New automation (blank editor)" });
  add({ area: "", name: "automations-playground", route: "/automations/playground", state: "Playground" });
  add({ area: "", name: "automations-all-runs", route: "/automations/runs", state: "All runs" });
  add({ area: "", name: "automation-edit", route: `/automations/${i.automation}`, state: "Automation editor (filled)", variants: D }, [i.automation]);
  add({ area: "", name: "automation-runs", route: `/automations/${i.automationWithRun ?? i.automation}/runs`, state: "Runs of one automation" }, [i.automation]);
  add({ area: "", name: "automation-run-detail", route: `/automations/${i.automationWithRun}/runs/${i.automationRun}`, state: "Run detail" }, [i.automationWithRun, i.automationRun]);
  add({ area: "", name: "automation-artifacts", route: `/automations/${i.automation}/artifacts`, state: "Artifacts" }, [i.automation]);
  add({ area: "", name: "assistant", route: "/assistant", state: "Assistant chat (seeded conversation)", variants: D });
  add({ area: "", name: "assistant-memory", route: "/automations/assistant/memory", state: "Assistant memory" });
  add({ area: "", name: "assistant-skills", route: "/automations/assistant/skills", state: "Assistant skills" });
  add({ area: "", name: "assistant-skill-new", route: "/automations/assistant/skills/new", state: "New assistant skill" });
  add({ area: "", name: "assistant-skill-edit", route: `/automations/assistant/skills/${i.skill}/edit`, state: "Edit an assistant skill" }, [i.skill]);
  add({ area: "", name: "settings-automations", route: "/settings/automations", state: "Automation settings" });
  add({ area: "", name: "settings-integrations", route: "/settings/integrations", state: "Integrations providers", variants: D });
  for (const p of refs.integrationProviders) {
    add({ area: "", name: `integration-${p.replaceAll(/[^a-z0-9]+/g, "-")}`, route: `/settings/integrations/provider/${p}`, state: `Connections of provider ${p}`, variants: ["desktop"] });
    add({ area: "", name: `integration-${p.replaceAll(/[^a-z0-9]+/g, "-")}-new`, route: `/settings/integrations/provider/${p}/new`, state: `New ${p} connection`, variants: ["desktop"] });
  }
  add({ area: "", name: "settings-notifications", route: "/settings/notifications", state: "My notification settings", variants: D });
  for (const s of ["channels", "schedule", "chat-accounts", "subscriptions"]) {
    add({ area: "", name: `settings-notifications-${s}`, route: `/settings/notifications/${s}`, state: `Notification settings: ${s}` });
  }
  add({ area: "", name: "settings-notifications-following", route: "/settings/notifications/subscriptions", state: "Following" });
  add({ area: "", name: "settings-notification-routing", route: "/settings/notification-routing", state: "Notification routing (admin)" });
  for (const s of ["retention", "attempts"]) {
    add({ area: "", name: `settings-notification-routing-${s}`, route: `/settings/notification-routing/${s}`, state: `Notification routing: ${s}` });
  }
  add({ area: "", name: "team-channel-edit", route: `/notifications/teams/${i.teamChannelTeam}/channels/${i.teamChannel}`, state: "Edit team channel" }, [i.teamChannel]);
  add({ area: "", name: "integration-connection-edit", route: `/settings/integrations/provider/integration-jira.jira/${i.jiraConnection}`, state: "Edit an integration connection (Jira)" }, [i.jiraConnection]);
  add({ area: "", name: "team-channel-new", route: `/notifications/teams/${i.team}/channels/new`, state: "New team channel" }, [i.team]);

  // ---- 07 on-call / voice ----------------------------------------------------------
  add({ area: "", name: "oncall-schedules", route: "/oncall", state: "On-call schedules", variants: D });
  add({ area: "", name: "oncall-schedule-edit", route: `/oncall/schedules/${i.schedule}`, state: "Schedule editor/timeline", variants: D }, [i.schedule]);
  add({ area: "", name: "oncall-schedule-new", route: "/oncall/schedules/new", state: "New schedule" });
  add({ area: "", name: "oncall-policies", route: "/oncall/policies", state: "Escalation policies" });
  add({ area: "", name: "oncall-policy-edit", route: `/oncall/policies/${i.policy}`, state: "Policy editor" }, [i.policy]);
  add({ area: "", name: "oncall-policy-new", route: "/oncall/policies/new", state: "New escalation policy" });
  add({ area: "", name: "oncall-pages", route: "/oncall/pages", state: "Pages list", variants: D });
  add({ area: "", name: "oncall-page-detail", route: `/oncall/pages/${i.page}`, state: "Page detail" }, [i.page]);
  add({ area: "", name: "oncall-paging-sync", route: "/oncall/paging-sync", state: "Sync with other tools" });
  add({ area: "", name: "voice-flows", route: "/settings/voice/flows", state: "Voice: call flows", variants: D });
  for (const s of ["provider", "speech", "pronunciations", "assistant"]) {
    add({ area: "", name: `voice-${s}`, route: `/settings/voice/${s}`, state: `Voice: ${s}` });
  }
  add({ area: "", name: "voice-flow-editor", route: `/settings/voice/builder/${i.flow}`, state: "Call flow builder" }, [i.flow]);
  add({ area: "", name: "voice-flow-new", route: "/settings/voice/builder/new", state: "New call flow" });

  // ---- 08 admin / settings / auth / misc ------------------------------------------------
  add({ area: "", name: "settings-landing", route: "/settings", state: "Settings landing", variants: D });
  add({ area: "", name: "settings-about", route: "/settings/about", state: "About" });
  add({ area: "", name: "profile", route: "/settings/profile", state: "Profile", variants: D });
  for (const s of ["password", "sign-in-methods", "sessions", "ai-agents", "teams"]) {
    add({ area: "", name: `profile-${s}`, route: `/settings/profile/${s}`, state: `Profile: ${s}` });
  }
  add({ area: "", name: "access", route: "/settings/access", state: "Teams and access", variants: D });
  for (const s of ["teams", "users", "link-requests", "roles", "guests", "applications", "checker"]) {
    add({ area: "", name: `access-${s}`, route: `/settings/access/${s}`, state: `Access: ${s}` });
  }
  add({ area: "", name: "access-role-new", route: "/settings/access/role/new", state: "New role" });
  add({ area: "", name: "access-role-edit", route: `/settings/access/role/${i.role}`, state: "Edit custom role" }, [i.role]);
  add({ area: "", name: "sign-in", route: "/settings/sign-in", state: "Sign-in strategies" });
  for (const s of ["registration"]) add({ area: "", name: `sign-in-${s}`, route: `/settings/sign-in/${s}`, state: `Sign-in: ${s}` });
  add({ area: "", name: "sign-in-strategy-edit", route: "/settings/sign-in/strategy/credential", state: "Edit sign-in method (credential)" });
  add({ area: "", name: "api-tokens", route: "/settings/api-tokens", state: "API tokens" });
  add({ area: "", name: "appearance", route: "/settings/appearance", state: "Appearance", variants: D });
  add({ area: "", name: "announcements", route: "/settings/announcements", state: "Announcements" });
  add({ area: "", name: "announcement-new", route: "/settings/announcements/new", state: "New announcement" });
  add({ area: "", name: "announcement-edit", route: `/settings/announcements/${i.announcement}/edit`, state: "Edit announcement" }, [i.announcement]);
  add({ area: "", name: "backstage-setup", route: "/settings/backstage/setup", state: "Backstage setup" });
  for (const s of ["import-preview", "team-sync", "identity-matching"]) add({ area: "", name: `backstage-setup-${s}`, route: `/settings/backstage/setup#section-${s}`, state: `Backstage setup: ${s}` });
  add({ area: "", name: "backstage-links", route: "/settings/backstage/links", state: "Backstage links" });
  add({ area: "", name: "embeds", route: "/settings/embeds", state: "Embeds" });
  add({ area: "", name: "findability", route: "/settings/findability", state: "Search statistics" });
  add({ area: "", name: "findability-report", route: "/settings/findability/report", state: "Search statistics, the numbers" });
  add({ area: "", name: "gitops", route: "/settings/gitops", state: "GitOps providers" });
  add({ area: "", name: "gitops-status", route: "/settings/gitops/status", state: "GitOps status" });
  add({ area: "", name: "gitops-provider-new", route: "/settings/gitops/provider/new", state: "New GitOps provider" });
  add({ area: "", name: "gitops-provider-edit", route: `/settings/gitops/provider/${i.gitops}`, state: "Edit GitOps provider" }, [i.gitops]);
  add({ area: "", name: "gitops-kind-registry", route: "/settings/developer/kind-registry", state: "GitOps kind registry" });
  add({ area: "", name: "developer", route: "/settings/developer", state: "Developer tools / API docs" });
  add({ area: "", name: "outbound-proxy", route: "/settings/outbound-proxy", state: "Outbound network" });
  for (const s of ["certificates", "mirrors", "fallback", "test", "offline"]) add({ area: "", name: `outbound-proxy-${s}`, route: `/settings/outbound-proxy/${s}`, state: `Outbound network: ${s}` });
  add({ area: "", name: "plugins", route: "/settings/plugins", state: "Plugins" });
  add({ area: "", name: "plugins-events", route: "/settings/plugins/events", state: "Plugin events" });
  add({ area: "", name: "plugins-install", route: "/settings/plugins/install", state: "Install plugin" });
  add({ area: "", name: "queue-and-cache", route: "/settings/queue-and-cache", state: "Queue and cache" });
  add({ area: "", name: "secrets", route: "/settings/secrets", state: "Secrets", variants: D });
  add({ area: "", name: "secret-detail", route: `/settings/secrets/secret/${i.secret}`, state: "Secret detail" }, [i.secret]);
  add({ area: "", name: "secrets-backend-setup", route: "/settings/secrets/backend/setup", state: "Secrets storage backend" });
  add({ area: "", name: "storage", route: "/settings/storage", state: "Storage" });
  add({ area: "", name: "storage-adapter", route: "/settings/storage/adapter/storage-local.local", state: "Storage adapter setup" });
  add({ area: "", name: "updates", route: "/settings/about/updates", state: "Updates" });
  add({ area: "", name: "usage-reporting", route: "/settings/about/usage-reports", state: "Usage reports" });
  for (const [page, section] of [["api-tokens", "tokens"], ["automations", "retention"], ["embeds", "surfaces"], ["health-checks", "notification-defaults"], ["problems", "retention"], ["queue-and-cache", "queue"], ["satellites", "satellites"], ["storage", "adapters"], ["appearance", "theme"], ["wall-links", "links"]] as const) {
    add({ area: "", name: `section-${page}-${section}`, route: `/settings/${page}/${section}`, state: `Settings ${page}, explicit section ${section}`, variants: ["desktop"] });
  }
  for (const strategy of ["notification-smtp.smtp", "notification-slack.slack", "notification-discord.discord", "notification-webhook.webhook"]) {
    add({ area: "", name: `delivery-channel-${strategy.split(".")[1]}`, route: `/settings/notification-routing/channel/${strategy}`, state: `Delivery channel setup: ${strategy}`, variants: ["desktop", "phone"] });
  }
  // Denied / error states
  add({ area: "", name: "denied-secrets", route: "/settings/secrets", state: "Team-scoped responder opens Secrets (denied)", who: "limited" });
  add({ area: "", name: "denied-access", route: "/settings/access", state: "Team-scoped responder opens Access (denied)", who: "limited" });
  add({ area: "", name: "denied-plugins", route: "/settings/plugins", state: "Team-scoped responder opens Plugins (denied)", who: "limited" });
  add({ area: "", name: "denied-health-check-new", route: "/health-checks/new", state: "Responder opens New health check", who: "limited" });
  add({ area: "", name: "not-found", route: "/this/page/does-not-exist", state: "404 inside the app shell" });
  add({ area: "", name: "not-found-detail", route: "/systems/00000000-0000-0000-0000-000000000000", state: "System that does not exist" });
  add({ area: "", name: "not-found-problem", route: "/problems/00000000-0000-0000-0000-000000000000", state: "Problem that does not exist" });
  // Logged-out auth pages
  for (const [name, route] of [["login", "/auth/login"], ["register", "/auth/register"], ["forgot-password", "/auth/forgot-password"], ["reset-password", "/auth/reset-password"], ["error", "/auth/error"], ["oauth-consent", "/auth/oauth-consent"], ["link-request-not-me", "/auth/link-requests/00000000-0000-0000-0000-000000000000/not-me"]] as const) {
    add({ area: "", name: `auth-${name}`, route, state: `Logged-out: ${route}`, who: "anon", variants: name === "login" ? D : ["desktop", "phone"] });
  }
  // Overlays
  add({ area: "", name: "overlay-command-palette", route: "/", state: "Command palette open", pre: async (p) => { await p.keyboard.press("Control+k"); await p.waitForTimeout(800); await p.keyboard.type("system"); await p.waitForTimeout(800); }, variants: ["desktop", "phone", "dark"] });
  add({ area: "", name: "overlay-notifications-bell", route: "/", state: "Notification bell popover", pre: async (p) => { await p.getByRole("button", { name: /notification/i }).first().click(); await p.waitForTimeout(800); } });
  add({ area: "", name: "overlay-user-menu", route: "/", state: "User menu open", pre: async (p) => { await p.getByRole("button", { name: /Alex Rivera/ }).first().click({ timeout: 6000 }); await p.waitForTimeout(500); } });
  add({ area: "", name: "overlay-assistant-panel", route: "/", state: "Assistant side panel open", pre: async (p) => { await p.getByRole("button", { name: /assistant/i }).first().click(); await p.waitForTimeout(1200); } });
  add({ area: "", name: "overlay-environment-picker", route: "/", state: "Environment picker open", pre: async (p) => { await p.getByRole("button", { name: /environments/i }).first().click(); await p.waitForTimeout(600); } });
  add({ area: "", name: "home-sections-expanded", route: "/", state: "Home with Reliability and Announcements cards expanded", pre: async (p) => { for (const n of [/^Reliability/, /^Announcements/]) { await p.getByRole("button", { name: n }).first().click({ timeout: 6000 }).catch(() => {}); await p.waitForTimeout(500); } } });
  add({ area: "", name: "overlay-keyboard-shortcuts", route: "/", state: "Keyboard shortcuts dialog (desktop only: the button is max-md:hidden)", pre: clickText(/^Keyboard shortcuts/), variants: ["desktop"] });
  add({ area: "", name: "overlay-tour", route: "/", state: "Guided tour opened from the account menu", pre: async (p) => { await p.getByRole("button", { name: /Alex Rivera/ }).first().click({ timeout: 6000 }); await p.getByRole("menuitem", { name: /Take the tour/ }).click({ timeout: 8000 }); await p.waitForTimeout(1500); }, variants: ["desktop"] });
  const dialogs: [string, string, string, RegExp, RegExp?][] = [
    ["", "groups-new-dialog", "/systems/groups", /^(New|Add|Create)/i],
    ["", "groups-delete-dialog", "/systems/groups", /^More actions for Payments$/, /^Delete/],
    ["", "groups-edit-dialog", "/systems/groups", /^Edit Payments$/],
    ["", "wall-links-new-dialog", "/settings/wall-links", /^(New|Add|Create)/i],
    ["", "teams-new-dialog", "/settings/access/teams", /^(New|Add|Create)/i],
    ["", "teams-open-team", "/settings/access/teams", /^Edit Payments/],
    ["", "applications-new-dialog", "/settings/access/applications", /^(New|Add|Create)/i],
    ["", "users-invite-dialog", "/settings/access/users", /^(New|Add|Create|Invite)/i],
    ["", "secrets-new-dialog", "/settings/secrets", /^(New|Add|Create)/i],
    ["", "secrets-rotation-dialog", "/settings/secrets", /^More actions/, /^Replacement schedule/],
    ["", "api-tokens-new-dialog", "/settings/api-tokens", /^(New|Add|Create|Generate)/i],
    ["", "dashboards-new-dialog", "/dashboards", /^(New|Add|Create)/i],
    ["", "incident-resolve-dialog", "/incidents", /^Resolve Database failover/],
    ["", "incident-delete-dialog", "/incidents", /^More actions for Database failover/, /^Delete/],
    ["", "slo-delete-dialog", "/slos", /^More actions for checkout-api/, /^Delete/],
    ["", "log-streams-new-dialog", "/settings/telemetry/log-streams", /^(New|Add|Create)/i],
    ["", "satellites-new-dialog", "/settings/satellites", /^(New|Add|Create)/i],
    // Script packages adds a package with a form on the page (the dlg2-script-package-* shots), so there is no dialog to open here.
    ["", "automation-delete-dialog", "/automations", /^More actions/, /^Delete/],
    ["", "integrations-new-connection", "/settings/integrations/provider/integration-jira.jira", /^(New|Add|Create)/i],
    ["", "oncall-delete-schedule-dialog", "/oncall", /^More actions for Payments primary/, /^Delete/],
    // Sync with other tools adds one with an inline form (its "Add tool" button is disabled until the form is valid), so there is no dialog to open; the page itself is the oncall-paging-sync shot.
    ["", "storage-adapter-dialog", "/settings/storage", /^(Set up|Configure|Edit|Add|New)/i],
  ];
  for (const [area, name, route, re, entry] of dialogs) {
    add({ area, name: `dialog-${name}`, route, state: `Dialog/drawer opened by the first button matching ${re}`, pre: async (p) => { await p.locator("main").getByRole("button", { name: re }).first().click({ timeout: 8000 }); if (entry) await p.getByRole("menuitem", { name: entry }).first().click({ timeout: 8000 }); await p.waitForTimeout(900); }, variants: ["desktop", "phone"] });
  }
  // Delete lives in the row's "More actions" menu, not on a button of its own.
  add({ area: "", name: "dialog-health-check-delete-dialog", route: "/health-checks", state: "Delete confirmation opened from the first row's More actions menu", pre: async (p) => { await p.locator("main").getByRole("button", { name: "More actions" }).first().click({ timeout: 8000 }); await p.waitForTimeout(400); await p.getByText("Delete", { exact: true }).first().click({ timeout: 8000 }); await p.waitForTimeout(900); }, variants: ["desktop", "phone"] });
  for (const f of ["Open", "Possible", "Ignored", "History"]) {
    add({ area: "", name: `anomalies-filter-${f.toLowerCase().replaceAll(' ', "-")}`, route: "/anomalies", state: `Anomalies filter: ${f}`, pre: async (p) => { await p.locator("main").getByRole("radio", { name: new RegExp(`^${f}`) }).first().click({ timeout: 8000 }); await p.waitForTimeout(600); }, variants: ["desktop"] });
  }
  add({ area: "", name: "overlay-sidebar-collapsed", route: "/", state: "Sidebar collapsed", pre: async (p) => { await p.getByRole("button", { name: /collapse/i }).first().click({ timeout: 6000 }); await p.waitForTimeout(600); }, variants: ["desktop"] });
  return { entries, skipped };
}

type Phase = "dialogs" | "flows" | "tour" | "extra" | "pages" | "states" | "crawl" | "report";

/** Param-free routes and every settings section / system tab the inventory knows. */
function inventoryEntries({ inventory, taken, systemId }: { inventory: Inventory; taken: ReadonlySet<string>; systemId?: string }): QaEntry[] {
  const out: QaEntry[] = [];
  const seen = new Set(taken);
  const push = ({ route, state, who }: { route: string; state: string; who?: QaEntry["who"] }) => {
    if (seen.has(route) || route.includes(":") || route === "*") return;
    seen.add(route);
    const name = `auto-${route.replaceAll(/[^a-z0-9]+/gi, "-").replaceAll(/^-|-$/g, "") || "home"}`;
    out.push({ area: "", name, route, state, who, kind: "route" });
  };
  for (const r of inventory.routes) {
    push({ route: r.path, state: `Route ${r.id} (derived from the plugin registry)`, who: r.chrome === "app" ? undefined : "anon" });
  }
  for (const page of inventory.settings) {
    for (const section of page.sections) push({ route: `/settings/${page.pageId}/${section}`, state: `Settings ${page.pageId}, section ${section}` });
  }
  if (systemId) for (const tab of inventory.systemTabs) push({ route: `/systems/${systemId}/${tab}`, state: `System hub tab ${tab}` });
  return out;
}

const pathOnly = (route: string): string => route.split(/[?#]/)[0] ?? route;

/**
 * One record per picture. A picture taken again under another label leaves its first record,
 * with the flags of the old picture, in the older file: files are read oldest first and the last one wins.
 */
async function readRecords(): Promise<{ records: ShotRecord[]; failed: { area: string; name: string; reason: string }[] }> {
  const byFile = new Map<string, ShotRecord>();
  const failed: { area: string; name: string; reason: string }[] = [];
  const files: { name: string; changedAt: number }[] = [];
  for await (const name of new Glob("records-*.json").scan({ cwd: QA_OUT_DIR })) {
    const info = await stat(path.join(QA_OUT_DIR, name));
    files.push({ name, changedAt: info.mtimeMs });
  }
  for (const { name } of files.toSorted((a, b) => a.changedAt - b.changedAt)) {
    const data = JSON.parse(await readFile(path.join(QA_OUT_DIR, name), "utf8")) as { records: ShotRecord[]; failed: typeof failed };
    for (const record of data.records) byFile.set(record.file, record);
    failed.push(...data.failed);
  }
  return { records: [...byFile.values()], failed };
}

/** Coverage, issues and manifest from every phase's records; throws when a route has no shot. */
export async function reportQa(): Promise<{ missingRoutes: number; missingDialogs: number }> {
  const inventory = await loadInventory();
  const { records, failed } = await readRecords();
  const rows = routeCoverage({ inventory, records });
  const dialogs = await dialogCoverage({ records });
  const { missingRoutes, uncoveredDialogs } = await writeCoverage({ rows, dialogs, shots: records.length });
  const withIssues = await writeIssues({ records, failed });
  let storybook: { file: string; title: string; theme: string }[] = [];
  try {
    const idx = JSON.parse(await readFile(path.join(QA_OUT_DIR, "storybook", "storybook-index.json"), "utf8")) as { title: string; file: string; fileDark?: string }[];
    storybook = idx.flatMap((s) => [
      { file: path.relative(QA_OUT_DIR, s.file.startsWith("/") ? s.file : path.join(QA_OUT_DIR, s.file)), title: s.title, theme: "light" },
      ...(s.fileDark ? [{ file: path.relative(QA_OUT_DIR, s.fileDark.startsWith("/") ? s.fileDark : path.join(QA_OUT_DIR, s.fileDark)), title: s.title, theme: "dark" }] : []),
    ]);
  } catch {
    // storybook not captured in this run
  }
  const taken = new Set(records.map((r) => `${r.name} (${r.variant})`));
  const stillFailed = new Set(failed.filter((f) => !taken.has(f.name)).map((f) => f.name)).size;
  await writeManifest({ records, inventory, storybook });
  console.log(`QA report: ${records.length} shots, ${stillFailed} failed entries (not retaken), ${withIssues} shots with issues; routes ${rows.length - missingRoutes.length}/${rows.length}, dialog components ${dialogs.length - uncoveredDialogs.length}/${dialogs.length}`);
  for (const r of missingRoutes) console.error(`  MISSING route ${r.pattern} ${r.missingParts.join(", ")}`);
  const missingDialogs = uncoveredDialogs.filter((d) => !KNOWN_UNREACHABLE_DIALOGS.has(d.file));
  for (const d of missingDialogs) console.error(`  MISSING dialog ${d.file}`);
  return { missingRoutes: missingRoutes.length, missingDialogs: missingDialogs.length };
}

export async function captureQa({
  databaseUrl,
}: {
  databaseUrl: string;
}): Promise<void> {
  const phases = (process.env.SHOTS_QA_PHASES ?? "pages,states,crawl,report").split(",") as Phase[];
  const run = (p: Phase): boolean => phases.includes(p);
  await mkdir(QA_OUT_DIR, { recursive: true });
  if (phases.some((p) => p !== "report")) {
    const { client } = await signInSession();
    // The team-channel editor needs a record; instances seeded before it existed get one now.
    await ensureQaExtras({ client, databaseUrl });
    // The service the checks of "orders-api" probe: "Test now" gets real answers.
    using fixture = startFixture({ answers: FIXTURE_NOW });
    const refs = await lookups({ databaseUrl });
    const inventory = await loadInventory();
    // Interactive shots consume one-time state (the welcome card / tour): reset it.
    const loose = client as unknown as { tips: { reset(input: object): Promise<unknown>; resetTour?(input: object): Promise<unknown> } };
    await loose.tips.reset({}).catch(() => {});
    await loose.tips.resetTour?.({}).catch(() => {});
    // A token is only shown when its link is made: drop the links of earlier runs, so the
    // list of wall links does not fill up with copies.
    await dropRunWallLinks({ databaseUrl });
    const links = client as unknown as { triage: { createWallLink(input: object): Promise<{ token: string }> } };
    const wall: { dashboard?: string; home?: string } = {};
    if (refs.ids.dashboard) wall.dashboard = await links.triage.createWallLink({ name: "QA dashboard wall", view: "dashboards.dashboard", scope: { kind: "dashboard", dashboardId: refs.ids.dashboard } }).catch(() => {}).then((l) => l?.token);
    wall.home = await links.triage.createWallLink({ name: "QA home wall", view: "home", scope: { kind: "systems", systemIds: refs.systemIds } }).catch(() => {}).then((l) => l?.token);
    const conns = client as unknown as { integration: { listConnections(i: object): Promise<{ connections?: { id: string }[] } | { id: string }[]> } };
    const listed = await conns.integration.listConnections({ providerId: "integration-jira.jira" }).catch((): null => null);
    refs.ids.jiraConnection = (Array.isArray(listed) ? listed : listed?.connections)?.[0]?.id;
    const { entries, skipped } = build(refs, wall);
    const limited = { email: "priya@acme.dev", password: "Checkstack-Demo-2026" };

    if (run("pages")) {
      const taken = new Set(entries.map((e) => pathOnly(e.route)));
      const auto = inventoryEntries({ inventory, taken, systemId: refs.ids.system }).map((e) => ({ ...e, area: AREAS[areaOf({ route: e.route, name: e.name })], variants: expandVariants(e) }));
      const runner = await createRunner({ limited, label: `pages${process.env.SHOTS_QA_LABEL ?? ""}` });
      try {
        await runner.shoot([...entries, ...auto], { lanes: true });
      } finally {
        await writeFile(path.join(QA_OUT_DIR, "skipped.json"), JSON.stringify(skipped, null, 1));
        await runner.close();
      }
    }
    if (run("dialogs")) {
      const dialogs = dialogEntries({ ids: refs.ids });
      const runner = await createRunner({ limited, label: "dialogs" });
      try {
        await runner.shoot(dialogs, { lanes: true });
      } finally {
        await runner.close();
      }
    }
    if (run("flows")) {
      const runner = await createRunner({ limited, label: "flows" });
      try {
        await runner.shoot(await flowEntries({ ids: refs.ids, databaseUrl, fixture, walls: wall }));
      } finally {
        await runner.close();
      }
    }
    if (run("tour")) {
      const resetTourState = async (): Promise<void> => {
        const db = new pg.Client({ connectionString: databaseUrl });
        await db.connect();
        try {
          await db.query("delete from plugin_tips.tour_chapter_progress");
          await db.query("delete from plugin_tips.user_tip_dismissal");
          await db.query("delete from plugin_tips.tour_baseline");
        } finally {
          await db.end();
        }
      };
      const runner = await createRunner({ limited, label: "tour" });
      try {
        // The welcome card is one-time state: reset it, then walk the tour.
        await loose.tips.reset({}).catch(() => {});
        await loose.tips.resetTour?.({}).catch(() => {});
        for (const variant of ["desktop", "phone"] as const) {
          await loose.tips.reset({}).catch(() => {});
          await loose.tips.resetTour?.({}).catch(() => {});
          const n = await captureTour({ runner, area: AREAS.I, variant, reset: resetTourState }).catch((error: unknown) => {
            console.warn(`  tour (${variant}) failed: ${String(error).slice(0, 160)}`);
            return 0;
          });
          console.log(`  tour ${variant}: ${n} shots`);
        }
      } finally {
        await runner.close();
      }
    }
    if (run("states")) {
      const states = stateEntries({ ids: { check: refs.ids.check, system: refs.ids.system, systemIds: refs.systemIds, statusSlug: refs.ids.statusSlug, dashboard: refs.ids.dashboard, incidentActive: refs.ids.incidentActive }, inventory })
        .map((e) => ({ ...e, area: AREAS[areaOf({ route: e.route, name: e.name })] }));
      const runner = await createRunner({ limited, label: "states" });
      try {
        await runner.shoot(states, { lanes: true });
      } finally {
        await runner.close();
      }
    }
    if (run("crawl")) {
      const routes = [
        ...new Map(
          [...inventory.routes.filter((r) => r.chrome === "app" && !r.path.includes(":")).map((r) => ({ name: r.id, route: r.path })),
            ...entries.filter((e) => !e.who && /^(system-hub-overview|system-tab-checks|health-check-edit|incident-active|slo-detail|automation-edit|oncall-schedule-edit|oncall-policy-edit|dashboard-view|status-page-builder|secret-detail|maintenance-detail|log-stream|access-teams)$/.test(e.name)).map((e) => ({ name: e.name, route: e.route }))]
            .map((r) => [r.route, r]),
        ).values(),
      ];
      const runner = await createRunner({ limited, label: "crawl" });
      try {
        await crawl({ runner, routes, variant: "desktop", cap: 16 });
        const phoneRoutes = routes.filter((r) => /^(\/systems|\/health-checks|\/incidents|\/settings\/access\/teams|\/settings\/secrets|\/oncall|\/automations|\/status-pages|\/settings\/satellites)$/.test(r.route));
        await crawl({ runner, routes: phoneRoutes, variant: "phone", cap: 6 });
        await crawl({ runner, routes: phoneRoutes.slice(0, 6), variant: "dark", cap: 5 });
      } finally {
        await runner.close();
      }
    }
  }
  if (run("report")) {
    const { missingRoutes, missingDialogs } = await reportQa();
    if (missingRoutes + missingDialogs > 0 && process.env.SHOTS_QA_ALLOW_GAPS !== "1") {
      throw new Error(`${missingRoutes} route(s) and ${missingDialogs} dialog component(s) have no QA shot (see COVERAGE.md)`);
    }
  }
}
