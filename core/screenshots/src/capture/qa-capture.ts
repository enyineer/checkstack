import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import type { Page } from "@playwright/test";
import { signInSession } from "../seed/client.ts";
import { createRunner, QA_OUT_DIR, type QaEntry } from "./qa-shoot.ts";

/**
 * Pre-1.0 visual QA inventory: every route the frontend registers, populated,
 * in desktop / phone (and dark for representative pages). Ids are looked up in
 * the database by name, so this runs against any instance seeded with
 * `SHOTS_SET=qa` (also a held one: `bun src/qa-capture-cli.ts`).
 */

const A = {
  home: "01-home-triage-problems",
  catalog: "02-catalog-systems",
  checks: "03-healthchecks-checks",
  signals: "04-signals-telemetry-anomaly-slo",
  incidents: "05-incidents-maintenance-statuspages-dashboards",
  automation: "06-automation-integrations-notifications",
  oncall: "07-oncall-voice",
  admin: "08-admin-settings-auth-ai-misc",
} as const;

const clickText = (name: string | RegExp) => async (page: Page) => {
  // Single-choice segmented controls are radios, everything else a button.
  await page.getByRole("button", { name }).or(page.getByRole("radio", { name })).first().click({ timeout: 8000 });
  await page.waitForTimeout(600);
};

async function lookups({ databaseUrl }: { databaseUrl: string }) {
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
    incidentActive: await one(`select id from plugin_incident.incidents where status<>'resolved' limit 1`),
    incidentResolved: await one(`select id from plugin_incident.incidents where status='resolved' limit 1`),
    maintenance: await one(`select id from plugin_maintenance.maintenances order by start_at limit 1`),
    slo: await one(`select id from plugin_slo.slo_objectives limit 1`),
    dashboard: await one(`select id from plugin_dashboards.dashboards limit 1`),
    statusPage: await one(`select id from plugin_statuspage.status_pages limit 1`),
    statusSlug: await one(`select slug from plugin_statuspage.status_pages limit 1`),
    schedule: await one(`select id from plugin_oncall.schedules order by name limit 1`),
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
  const systemIds = await rows(`select id from plugin_catalog.systems order by name limit 8`).then((r) => r.map((x) => x.id as string)).catch((): string[] => []);
  const incidentsAll = await rows(`select id from plugin_incident.incidents`).catch(() => []);
  await pool.end();
  return { ids, problems, strategies, checks, integrationProviders, incidentsAll, systemIds };
}

type Maybe = string | undefined;

function build(refs: Awaited<ReturnType<typeof lookups>>, wall: { dashboard?: string; home?: string }): {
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
    entries.push(e);
  };
  const D = ["desktop", "phone", "dark"] as const;

  // ---- 01 home, triage, problems --------------------------------------------
  add({ area: A.home, name: "home", route: "/", state: "Home with needs-attention triage", variants: D });
  add({ area: A.home, name: "home-all-scope", route: "/?scope=all", state: "Home, scope = all systems" });
  add({ area: A.home, name: "problems-list", route: "/problems", state: "Problems list (open)", variants: D });
  add({ area: A.home, name: "problems-list-all", route: "/problems?state=all", state: "Problems list, all states" });
  const byKind = new Map<string, { id: string; state: string }>();
  for (const p of refs.problems) {
    const k = `${p.kind_id}/${p.state}`;
    if (!byKind.has(k)) byKind.set(k, { id: p.id as string, state: p.state as string });
  }
  let n = 0;
  for (const [k, p] of byKind) {
    n++;
    if (n > 24) break;
    add({ area: A.home, name: `problem-detail-${k.replaceAll(/[^a-z0-9]+/gi, "-")}`, route: `/problems/${p.id}`, state: `Problem detail: ${k}`, variants: n === 1 ? D : ["desktop", "phone"] });
  }
  add({ area: A.home, name: "notifications-inbox", route: "/notifications", state: "Notification inbox" });
  add({ area: A.home, name: "wall-no-token", route: "/triage/wall", state: "Wall screen opened without a link token", who: "anon" });
  add({ area: A.home, name: "wall-home", route: `/triage/wall#${encodeURIComponent(wall.home ?? "")}`, state: "Home wall opened from a wall link (anonymous, kiosk)", who: "anon", variants: ["desktop", "phone", "dark"] }, [wall.home]);
  add({ area: A.home, name: "wall-dashboard", route: `/triage/wall#${encodeURIComponent(wall.dashboard ?? "")}`, state: "Dashboard wall opened from a wall link (anonymous, kiosk)", who: "anon" }, [wall.dashboard]);
  add({ area: A.home, name: "settings-problems", route: "/settings/problems", state: "Problems settings" });
  add({ area: A.home, name: "settings-wall-links", route: "/settings/wall-links", state: "Wall links" });
  add({ area: A.home, name: "home-limited-user", route: "/", state: "Home as a team-scoped responder", who: "limited" });

  // ---- 02 catalog ------------------------------------------------------------
  add({ area: A.catalog, name: "systems-table", route: "/systems", state: "Systems, table view", variants: D });
  add({ area: A.catalog, name: "systems-grouped", route: "/systems", state: "Systems, grouped view", pre: clickText(/^Grouped$/) });
  add({ area: A.catalog, name: "systems-preview-drawer", route: "/systems", state: "System preview drawer open", pre: async (p) => { await p.getByRole("button", { name: /^Preview checkout-api/ }).first().click(); await p.waitForTimeout(1200); } });
  add({ area: A.catalog, name: "systems-configure", route: "/systems", state: "Systems > Edit list", pre: clickText(/^Edit list$/) });
  add({ area: A.catalog, name: "systems-new", route: "/systems/new", state: "New system form (empty)" });
  add({ area: A.catalog, name: "groups", route: "/systems/groups", state: "Groups" });
  add({ area: A.catalog, name: "environments", route: "/systems/environments", state: "Environments" });
  add({ area: A.catalog, name: "environment-new", route: "/systems/environments/new", state: "New environment form" });
  add({ area: A.catalog, name: "environment-edit", route: `/systems/environments/${i.env}`, state: "Edit environment" }, [i.env]);
  add({ area: A.catalog, name: "dependency-map", route: "/systems/map", state: "Dependency map", variants: D });
  add({ area: A.catalog, name: "system-hub-overview", route: `/systems/${i.system}`, state: "System hub: checkout-api overview (failing, incidents, SLO)", variants: D }, [i.system]);
  add({ area: A.catalog, name: "system-hub-payments", route: `/systems/${i.payments}`, state: "System hub: payments-service" }, [i.payments]);
  add({ area: A.catalog, name: "system-hub-empty", route: `/systems/${i.emptySystem}`, state: "System hub: system with no checks" }, [i.emptySystem]);
  add({ area: A.catalog, name: "system-hub-limited", route: `/systems/${i.system}`, state: "System hub as team-scoped responder", who: "limited" }, [i.system]);
  add({ area: A.catalog, name: "system-actions-menu", route: `/systems/${i.system}`, state: "System hub: actions menu open", pre: async (p) => { await p.getByRole("button", { name: /actions|more/i }).first().click({ timeout: 6000 }); await p.waitForTimeout(500); } }, [i.system]);

  for (const tab of ["problems", "checks", "slos", "incidents", "anomalies", "signals", "dependencies", "dashboards", "automations", "settings"]) {
    add({ area: A.catalog, name: `system-tab-${tab}`, route: `/systems/${i.system}/${tab}`, state: `System hub tab ${tab} (checkout-api)`, variants: tab === "checks" || tab === "problems" ? D : ["desktop", "phone"] }, [i.system]);
  }
  for (const tab of ["problems", "checks", "slos", "incidents", "signals", "dependencies", "settings"]) {
    add({ area: A.catalog, name: `system-tab-empty-${tab}`, route: `/systems/${i.emptySystem}/${tab}`, state: `System hub tab ${tab} on a system with no checks (empty state)`, variants: ["desktop"] }, [i.emptySystem]);
  }

  // ---- 03 health checks ------------------------------------------------------
  add({ area: A.checks, name: "monitors-index", route: "/monitors", state: "Monitors index", variants: D });
  add({ area: A.checks, name: "health-checks-index", route: "/health-checks", state: "Health checks list (many strategies)", variants: D });
  add({ area: A.checks, name: "health-checks-runs", route: "/health-checks/runs", state: "All runs" });
  add({ area: A.checks, name: "health-check-new", route: "/health-checks/new", state: "New health check (empty editor)" });
  add({ area: A.checks, name: "health-check-edit", route: `/health-checks/${i.check}`, state: "Health check editor (HTTP, filled)", variants: D }, [i.check]);
  add({ area: A.checks, name: "health-check-runs", route: `/health-checks/${i.check}/runs`, state: "Runs of one check" }, [i.check]);
  add({ area: A.checks, name: "health-check-system-history", route: `/health-checks/${i.check}/systems/${i.system}`, state: "Run history of a check on a system" }, [i.check, i.system]);
  add({ area: A.checks, name: "health-check-run-healthy", route: `/health-checks/${i.check}/systems/${i.system}/runs/${i.run}`, state: "Run detail (latest)" }, [i.check, i.system, i.run]);
  add({ area: A.checks, name: "health-check-run-failed", route: `/health-checks/${i.check}/systems/${i.system}/runs/${i.failedRun}`, state: "Run detail (failed run)" }, [i.check, i.system, i.failedRun]);
  for (const [idx, c] of refs.checks.slice(0, 14).entries()) {
    add({ area: A.checks, name: `health-check-editor-${String(idx + 1).padStart(2, "0")}`, route: `/health-checks/${c.id}`, state: `Editor of seeded check #${idx + 1} (strategy variety)`, variants: ["desktop"] });
  }
  add({ area: A.checks, name: "settings-health-checks", route: "/settings/health-checks", state: "Health check platform defaults" });
  add({ area: A.checks, name: "settings-satellites", route: "/settings/satellites", state: "Satellites (one online, one offline)" });
  add({ area: A.checks, name: "settings-script-packages", route: "/settings/script-packages", state: "Script packages", variants: D });
  add({ area: A.checks, name: "settings-script-packages-sandbox", route: "/settings/script-packages/sandbox", state: "Script sandbox policy" });

  // ---- 04 signals / anomaly / slo / telemetry ------------------------------------
  add({ area: A.signals, name: "explore", route: "/explore", state: "Explore landing" });
  add({ area: A.signals, name: "signals", route: "/signals", state: "Signals overview", variants: D });
  for (const kind of ["logs", "metrics", "traces"]) {
    add({ area: A.signals, name: `signals-${kind}`, route: `/signals/${kind}`, state: `Signals: ${kind}` });
  }
  add({ area: A.signals, name: "log-stream", route: `/signals/logs/streams/${i.logStream}`, state: "Log stream detail", variants: D }, [i.logStream]);
  add({ area: A.signals, name: "metric-stream", route: `/signals/metrics/streams/${i.metricStream}`, state: "Metric stream detail" }, [i.metricStream]);
  add({ area: A.signals, name: "trace-stream", route: `/signals/traces/streams/${i.traceStream}`, state: "Trace stream detail" }, [i.traceStream]);
  add({ area: A.signals, name: "dashboards-explore", route: "/dashboards/explore", state: "Query explorer" });
  add({ area: A.signals, name: "anomalies-detected", route: "/anomalies", state: "Anomalies (detected)", variants: D });
  add({ area: A.signals, name: "anomalies-rules", route: "/anomalies", state: "Anomalies rules tab", pre: async (p) => { await p.getByRole("tab", { name: /^Settings/ }).first().click({ timeout: 8000 }); await p.waitForTimeout(600); } });
  add({ area: A.signals, name: "slos", route: "/slos", state: "SLO overview", variants: D });
  add({ area: A.signals, name: "slo-detail", route: `/slos/${i.slo}`, state: "SLO detail", variants: D }, [i.slo]);
  add({ area: A.signals, name: "slo-edit", route: `/slos/${i.slo}/edit`, state: "Edit SLO" }, [i.slo]);
  add({ area: A.signals, name: "slo-new", route: "/slos/new", state: "New SLO (empty)" });
  add({ area: A.signals, name: "settings-telemetry", route: "/settings/telemetry", state: "Telemetry sources" });
  add({ area: A.signals, name: "settings-telemetry-logs", route: "/settings/telemetry/log-streams", state: "Log streams admin" });
  add({ area: A.signals, name: "settings-telemetry-metrics", route: "/settings/telemetry/metric-streams", state: "Metric streams admin" });
  add({ area: A.signals, name: "settings-telemetry-traces", route: "/settings/telemetry/trace-streams", state: "Trace streams admin" });
  add({ area: A.signals, name: "telemetry-source-new", route: "/settings/telemetry/source/new", state: "New telemetry source" });
  add({ area: A.signals, name: "telemetry-source-edit", route: `/settings/telemetry/source/${i.source}`, state: "Edit telemetry source" }, [i.source]);

  // ---- 05 incidents / maintenance / status pages / dashboards --------------------
  add({ area: A.incidents, name: "incidents", route: "/incidents", state: "Incidents list", variants: D });
  add({ area: A.incidents, name: "incident-active", route: `/incidents/${i.incidentActive}`, state: "Active incident timeline", variants: D }, [i.incidentActive]);
  add({ area: A.incidents, name: "incident-resolved", route: `/incidents/${i.incidentResolved}`, state: "Resolved incident" }, [i.incidentResolved]);
  add({ area: A.incidents, name: "incident-edit", route: `/incidents/${i.incidentActive}/edit`, state: "Edit incident" }, [i.incidentActive]);
  add({ area: A.incidents, name: "incident-new", route: "/incidents/new", state: "Report incident (empty)" });
  add({ area: A.incidents, name: "maintenance", route: "/maintenance", state: "Maintenance list" });
  add({ area: A.incidents, name: "maintenance-detail", route: `/maintenance/${i.maintenance}`, state: "Maintenance window detail" }, [i.maintenance]);
  add({ area: A.incidents, name: "maintenance-edit", route: `/maintenance/${i.maintenance}/edit`, state: "Edit maintenance" }, [i.maintenance]);
  add({ area: A.incidents, name: "maintenance-new", route: "/maintenance/new", state: "Schedule maintenance (empty)" });
  add({ area: A.incidents, name: "status-pages", route: "/status-pages", state: "Status pages list" });
  add({ area: A.incidents, name: "status-page-builder", route: `/status-pages/${i.statusPage}`, state: "Status page builder", variants: D }, [i.statusPage]);
  add({ area: A.incidents, name: "status-page-new", route: "/status-pages/new", state: "New status page" });
  add({ area: A.incidents, name: "status-page-public", route: `/statuspage/view/${i.statusSlug}`, state: "Public status page (anonymous)", who: "anon", variants: D }, [i.statusSlug]);
  add({ area: A.incidents, name: "status-page-public-incident", route: `/statuspage/view/${i.statusSlug}/incident/${i.incidentActive}`, state: "Public status page incident", who: "anon" }, [i.statusSlug, i.incidentActive]);
  add({ area: A.incidents, name: "status-page-public-maintenance", route: `/statuspage/view/${i.statusSlug}/maintenance/${i.maintenance}`, state: "Public status page maintenance", who: "anon" }, [i.statusSlug, i.maintenance]);
  add({ area: A.incidents, name: "dashboards", route: "/dashboards", state: "Dashboards list" });
  add({ area: A.incidents, name: "dashboard-view", route: `/dashboards/${i.dashboard}`, state: "Dashboard (populated panels)", variants: D }, [i.dashboard]);
  add({ area: A.incidents, name: "dashboard-public", route: `/dashboards/public/${i.dashboard}`, state: "Public dashboard route", who: "anon" }, [i.dashboard]);

  // ---- 06 automation / integrations / notifications ---------------------------------
  add({ area: A.automation, name: "automations", route: "/automations", state: "Automations list", variants: D });
  add({ area: A.automation, name: "automations-templates", route: "/automations/templates", state: "Automation templates" });
  add({ area: A.automation, name: "automations-new", route: "/automations/new/blank", state: "New automation (blank editor)" });
  add({ area: A.automation, name: "automations-playground", route: "/automations/playground", state: "Playground" });
  add({ area: A.automation, name: "automations-all-runs", route: "/automations/runs", state: "All runs" });
  add({ area: A.automation, name: "automation-edit", route: `/automations/${i.automation}`, state: "Automation editor (filled)", variants: D }, [i.automation]);
  add({ area: A.automation, name: "automation-runs", route: `/automations/${i.automationWithRun ?? i.automation}/runs`, state: "Runs of one automation" }, [i.automation]);
  add({ area: A.automation, name: "automation-run-detail", route: `/automations/${i.automationWithRun}/runs/${i.automationRun}`, state: "Run detail" }, [i.automationWithRun, i.automationRun]);
  add({ area: A.automation, name: "automation-artifacts", route: `/automations/${i.automation}/artifacts`, state: "Artifacts" }, [i.automation]);
  add({ area: A.automation, name: "assistant", route: "/assistant", state: "Assistant chat (seeded conversation)", variants: D });
  add({ area: A.automation, name: "assistant-memory", route: "/automations/assistant/memory", state: "Assistant memory" });
  add({ area: A.automation, name: "assistant-skills", route: "/automations/assistant/skills", state: "Assistant skills" });
  add({ area: A.automation, name: "settings-automations", route: "/settings/automations", state: "Automation settings" });
  add({ area: A.automation, name: "settings-integrations", route: "/settings/integrations", state: "Integrations providers", variants: D });
  for (const p of refs.integrationProviders) {
    add({ area: A.automation, name: `integration-${p.replaceAll(/[^a-z0-9]+/g, "-")}`, route: `/settings/integrations/provider/${p}`, state: `Connections of provider ${p}`, variants: ["desktop"] });
    add({ area: A.automation, name: `integration-${p.replaceAll(/[^a-z0-9]+/g, "-")}-new`, route: `/settings/integrations/provider/${p}/new`, state: `New ${p} connection`, variants: ["desktop"] });
  }
  add({ area: A.automation, name: "settings-notifications", route: "/settings/notifications", state: "My notification settings", variants: D });
  for (const s of ["channels", "schedule", "chat-accounts", "subscriptions"]) {
    add({ area: A.automation, name: `settings-notifications-${s}`, route: `/settings/notifications/${s}`, state: `Notification settings: ${s}` });
  }
  add({ area: A.automation, name: "settings-notifications-following", route: "/settings/notifications/subscriptions", state: "Following" });
  add({ area: A.automation, name: "settings-notification-routing", route: "/settings/notification-routing", state: "Notification routing (admin)" });
  for (const s of ["retention", "attempts"]) {
    add({ area: A.automation, name: `settings-notification-routing-${s}`, route: `/settings/notification-routing/${s}`, state: `Notification routing: ${s}` });
  }
  add({ area: A.automation, name: "team-channel-new", route: `/notifications/teams/${i.team}/channels/new`, state: "New team channel" }, [i.team]);

  // ---- 07 on-call / voice ----------------------------------------------------------
  add({ area: A.oncall, name: "oncall-schedules", route: "/oncall", state: "On-call schedules", variants: D });
  add({ area: A.oncall, name: "oncall-schedule-edit", route: `/oncall/schedules/${i.schedule}`, state: "Schedule editor/timeline", variants: D }, [i.schedule]);
  add({ area: A.oncall, name: "oncall-schedule-new", route: "/oncall/schedules/new", state: "New schedule" });
  add({ area: A.oncall, name: "oncall-policies", route: "/oncall/policies", state: "Escalation policies" });
  add({ area: A.oncall, name: "oncall-policy-edit", route: `/oncall/policies/${i.policy}`, state: "Policy editor" }, [i.policy]);
  add({ area: A.oncall, name: "oncall-policy-new", route: "/oncall/policies/new", state: "New policy" });
  add({ area: A.oncall, name: "oncall-pages", route: "/oncall/pages", state: "Pages list", variants: D });
  add({ area: A.oncall, name: "oncall-page-detail", route: `/oncall/pages/${i.page}`, state: "Page detail" }, [i.page]);
  add({ area: A.oncall, name: "oncall-paging-sync", route: "/oncall/paging-sync", state: "Paging sync" });
  add({ area: A.oncall, name: "voice-flows", route: "/settings/voice", state: "Voice: call flows", variants: D });
  for (const s of ["provider", "speech", "pronunciations", "assistant"]) {
    add({ area: A.oncall, name: `voice-${s}`, route: `/settings/voice/${s}`, state: `Voice: ${s}` });
  }
  add({ area: A.oncall, name: "voice-flow-editor", route: `/settings/voice/builder/${i.flow}`, state: "Call flow builder" }, [i.flow]);
  add({ area: A.oncall, name: "voice-flow-new", route: "/settings/voice/builder/new", state: "New call flow" });

  // ---- 08 admin / settings / auth / misc ------------------------------------------------
  add({ area: A.admin, name: "settings-landing", route: "/settings", state: "Settings landing", variants: D });
  add({ area: A.admin, name: "settings-about", route: "/settings/about", state: "About" });
  add({ area: A.admin, name: "profile", route: "/settings/profile", state: "Profile", variants: D });
  for (const s of ["password", "sign-in-methods", "sessions", "ai-agents", "teams"]) {
    add({ area: A.admin, name: `profile-${s}`, route: `/settings/profile/${s}`, state: `Profile: ${s}` });
  }
  add({ area: A.admin, name: "access", route: "/settings/access", state: "Teams and access", variants: D });
  for (const s of ["teams", "users", "link-requests", "roles", "guests", "applications", "checker"]) {
    add({ area: A.admin, name: `access-${s}`, route: `/settings/access/${s}`, state: `Access: ${s}` });
  }
  add({ area: A.admin, name: "access-role-new", route: "/settings/access/role/new", state: "New role" });
  add({ area: A.admin, name: "access-role-edit", route: `/settings/access/role/${i.role}`, state: "Edit custom role" }, [i.role]);
  add({ area: A.admin, name: "sign-in", route: "/settings/sign-in", state: "Sign-in strategies" });
  for (const s of ["registration", "mcp"]) add({ area: A.admin, name: `sign-in-${s}`, route: `/settings/sign-in/${s}`, state: `Sign-in: ${s}` });
  add({ area: A.admin, name: "sign-in-strategy-edit", route: "/settings/sign-in/strategy/credential", state: "Edit sign-in method (credential)" });
  add({ area: A.admin, name: "api-tokens", route: "/settings/api-tokens", state: "API tokens" });
  add({ area: A.admin, name: "appearance", route: "/settings/appearance", state: "Appearance", variants: D });
  add({ area: A.admin, name: "announcements", route: "/settings/announcements", state: "Announcements" });
  add({ area: A.admin, name: "announcement-new", route: "/settings/announcements/new", state: "New announcement" });
  add({ area: A.admin, name: "announcement-edit", route: `/settings/announcements/${i.announcement}/edit`, state: "Edit announcement" }, [i.announcement]);
  add({ area: A.admin, name: "backstage-setup", route: "/settings/backstage/setup", state: "Backstage setup" });
  for (const s of ["import-preview", "team-sync", "identity-matching"]) add({ area: A.admin, name: `backstage-setup-${s}`, route: `/settings/backstage/setup#section-${s}`, state: `Backstage setup: ${s}` });
  add({ area: A.admin, name: "backstage-links", route: "/settings/backstage/links", state: "Backstage links" });
  add({ area: A.admin, name: "embeds", route: "/settings/embeds", state: "Embeds" });
  add({ area: A.admin, name: "findability", route: "/settings/findability", state: "Findability" });
  add({ area: A.admin, name: "findability-report", route: "/settings/findability/report", state: "Findability report" });
  add({ area: A.admin, name: "gitops", route: "/settings/gitops", state: "GitOps providers" });
  add({ area: A.admin, name: "gitops-status", route: "/settings/gitops/status", state: "GitOps status" });
  add({ area: A.admin, name: "gitops-provider-new", route: "/settings/gitops/provider/new", state: "New GitOps provider" });
  add({ area: A.admin, name: "gitops-provider-edit", route: `/settings/gitops/provider/${i.gitops}`, state: "Edit GitOps provider" }, [i.gitops]);
  add({ area: A.admin, name: "gitops-kind-registry", route: "/settings/developer/kind-registry", state: "GitOps kind registry" });
  add({ area: A.admin, name: "developer", route: "/settings/developer", state: "Developer tools / API docs" });
  add({ area: A.admin, name: "outbound-proxy", route: "/settings/outbound-proxy", state: "Outbound network" });
  for (const s of ["certificates", "mirrors", "fallback", "test", "offline"]) add({ area: A.admin, name: `outbound-proxy-${s}`, route: `/settings/outbound-proxy/${s}`, state: `Outbound network: ${s}` });
  add({ area: A.admin, name: "plugins", route: "/settings/plugins", state: "Plugins" });
  add({ area: A.admin, name: "plugins-events", route: "/settings/plugins/events", state: "Plugin events" });
  add({ area: A.admin, name: "plugins-install", route: "/settings/plugins/install", state: "Install plugin" });
  add({ area: A.admin, name: "queue-and-cache", route: "/settings/queue-and-cache", state: "Queue and cache" });
  add({ area: A.admin, name: "secrets", route: "/settings/secrets", state: "Secrets", variants: D });
  add({ area: A.admin, name: "secret-detail", route: `/settings/secrets/secret/${i.secret}`, state: "Secret detail" }, [i.secret]);
  add({ area: A.admin, name: "secrets-backend-setup", route: "/settings/secrets/backend/setup", state: "Secrets storage backend" });
  add({ area: A.admin, name: "storage", route: "/settings/storage", state: "Storage" });
  add({ area: A.admin, name: "storage-adapter", route: "/settings/storage/adapter/local", state: "Storage adapter setup" });
  add({ area: A.admin, name: "updates", route: "/settings/about/updates", state: "Updates" });
  add({ area: A.admin, name: "usage-reporting", route: "/settings/about/usage-reports", state: "Usage reporting" });
  for (const [page, section] of [["api-tokens", "tokens"], ["automations", "retention"], ["backstage-links", "links"], ["embeds", "surfaces"], ["health-checks", "notification-defaults"], ["problems", "retention"], ["queue-and-cache", "queue"], ["satellites", "satellites"], ["storage", "adapters"], ["appearance", "theme"], ["wall-links", "links"], ["updates", "update-check"], ["usage-reporting", "level"]] as const) {
    add({ area: A.admin, name: `section-${page}-${section}`, route: `/settings/${page}/${section}`, state: `Settings ${page}, explicit section ${section}`, variants: ["desktop"] });
  }
  for (const strategy of ["notification-smtp.smtp", "notification-slack.slack", "notification-discord.discord", "notification-webhook.webhook"]) {
    add({ area: A.automation, name: `delivery-channel-${strategy.split(".")[1]}`, route: `/settings/notification-routing/channel/${strategy}`, state: `Delivery channel setup: ${strategy}`, variants: ["desktop", "phone"] });
  }
  // Denied / error states
  add({ area: A.admin, name: "denied-secrets", route: "/settings/secrets", state: "Team-scoped responder opens Secrets (denied)", who: "limited" });
  add({ area: A.admin, name: "denied-access", route: "/settings/access", state: "Team-scoped responder opens Access (denied)", who: "limited" });
  add({ area: A.admin, name: "denied-plugins", route: "/settings/plugins", state: "Team-scoped responder opens Plugins (denied)", who: "limited" });
  add({ area: A.admin, name: "denied-health-check-new", route: "/health-checks/new", state: "Responder opens New health check", who: "limited" });
  add({ area: A.admin, name: "not-found", route: "/this/page/does-not-exist", state: "404 inside the app shell" });
  add({ area: A.admin, name: "not-found-detail", route: "/systems/00000000-0000-0000-0000-000000000000", state: "System that does not exist" });
  add({ area: A.admin, name: "not-found-problem", route: "/problems/00000000-0000-0000-0000-000000000000", state: "Problem that does not exist" });
  // Logged-out auth pages
  for (const [name, route] of [["login", "/auth/login"], ["register", "/auth/register"], ["forgot-password", "/auth/forgot-password"], ["reset-password", "/auth/reset-password"], ["error", "/auth/error"], ["oauth-consent", "/auth/oauth-consent"], ["link-request-not-me", "/auth/link-requests/00000000-0000-0000-0000-000000000000/not-me"]] as const) {
    add({ area: A.admin, name: `auth-${name}`, route, state: `Logged-out: ${route}`, who: "anon", variants: name === "login" ? D : ["desktop", "phone"] });
  }
  // Overlays
  add({ area: A.home, name: "overlay-command-palette", route: "/", state: "Command palette open", pre: async (p) => { await p.keyboard.press("Control+k"); await p.waitForTimeout(800); await p.keyboard.type("system"); await p.waitForTimeout(800); }, variants: ["desktop", "phone", "dark"] });
  add({ area: A.home, name: "overlay-notifications-bell", route: "/", state: "Notification bell popover", pre: async (p) => { await p.getByRole("button", { name: /notification/i }).first().click(); await p.waitForTimeout(800); } });
  add({ area: A.home, name: "overlay-user-menu", route: "/", state: "User menu open", pre: async (p) => { await p.getByRole("button", { name: /Alex Rivera/ }).first().click({ timeout: 6000 }); await p.waitForTimeout(500); } });
  add({ area: A.home, name: "overlay-assistant-panel", route: "/", state: "Assistant side panel open", pre: async (p) => { await p.getByRole("button", { name: /assistant/i }).first().click(); await p.waitForTimeout(1200); } });
  add({ area: A.home, name: "overlay-environment-picker", route: "/", state: "Environment picker open", pre: async (p) => { await p.getByRole("button", { name: /environments/i }).first().click(); await p.waitForTimeout(600); } });
  add({ area: A.home, name: "home-sections-expanded", route: "/", state: "Home with Reliability, Announcements and Welcome cards expanded", pre: async (p) => { for (const n of [/^Reliability/, /^Announcements/, /^Welcome to Checkstack/]) { await p.getByRole("button", { name: n }).first().click({ timeout: 6000 }).catch(() => {}); await p.waitForTimeout(500); } } });
  add({ area: A.home, name: "overlay-keyboard-shortcuts", route: "/", state: "Keyboard shortcuts dialog (desktop only: the button is max-md:hidden)", pre: clickText(/^Keyboard shortcuts/), variants: ["desktop"] });
  add({ area: A.home, name: "overlay-tour", route: "/", state: "Guided tour started from the welcome card", pre: async (p) => { await p.getByRole("button", { name: /Welcome to Checkstack/ }).first().click({ timeout: 8000 }); await p.waitForTimeout(600); await p.getByRole("button", { name: /Take the full tour/ }).first().click({ timeout: 8000 }); await p.waitForTimeout(1500); }, variants: ["desktop"] });
  const dialogs: [string, string, string, RegExp][] = [
    [A.catalog, "groups-new-dialog", "/systems/groups", /^(New|Add|Create)/i],
    [A.catalog, "groups-delete-dialog", "/systems/groups", /^Delete Payments$/],
    [A.catalog, "groups-edit-dialog", "/systems/groups", /^Edit Payments$/],
    [A.home, "wall-links-new-dialog", "/settings/wall-links", /^(New|Add|Create)/i],
    [A.admin, "teams-new-dialog", "/settings/access/teams", /^(New|Add|Create)/i],
    [A.admin, "teams-open-team", "/settings/access/teams", /^Open Payments/],
    [A.admin, "applications-new-dialog", "/settings/access/applications", /^(New|Add|Create)/i],
    [A.admin, "users-invite-dialog", "/settings/access/users", /^(New|Add|Create|Invite)/i],
    [A.admin, "secrets-new-dialog", "/settings/secrets", /^(New|Add|Create)/i],
    [A.admin, "secrets-rotation-dialog", "/settings/secrets", /^Rotation policy/],
    [A.admin, "api-tokens-new-dialog", "/settings/api-tokens", /^(New|Add|Create|Generate)/i],
    [A.incidents, "dashboards-new-dialog", "/dashboards", /^(New|Add|Create)/i],
    [A.incidents, "incident-resolve-dialog", "/incidents", /^Resolve Checkout/],
    [A.incidents, "incident-delete-dialog", "/incidents", /^Delete Checkout/],
    [A.signals, "slo-delete-dialog", "/slos", /^Delete SLO for checkout-api/],
    [A.signals, "log-streams-new-dialog", "/settings/telemetry/log-streams", /^(New|Add|Create)/i],
    [A.checks, "satellites-new-dialog", "/settings/satellites", /^(New|Add|Create)/i],
    [A.checks, "script-packages-add-dialog", "/settings/script-packages", /^(New|Add|Create|Install)/i],
    [A.automation, "automation-delete-dialog", "/automations", /^Delete automation/],
    [A.automation, "integrations-new-connection", "/settings/integrations/provider/integration-jira.jira", /^(New|Add|Create)/i],
    [A.oncall, "oncall-delete-schedule-dialog", "/oncall", /^Delete Payments primary/],
    // Paging sync adds a target with an inline form (its "New target" button is disabled until the form is valid), so there is no dialog to open; the page itself is the oncall-paging-sync shot.
    [A.admin, "storage-adapter-dialog", "/settings/storage", /^(Set up|Configure|Edit|Add|New)/i],
  ];
  for (const [area, name, route, re] of dialogs) {
    add({ area, name: `dialog-${name}`, route, state: `Dialog/drawer opened by the first button matching ${re}`, pre: async (p) => { await p.locator("main").getByRole("button", { name: re }).first().click({ timeout: 8000 }); await p.waitForTimeout(900); }, variants: ["desktop", "phone"] });
  }
  // Delete lives in the row's "More actions" menu, not on a button of its own.
  add({ area: A.checks, name: "dialog-health-check-delete-dialog", route: "/health-checks", state: "Delete confirmation opened from the first row's More actions menu", pre: async (p) => { await p.locator("main").getByRole("button", { name: "More actions" }).first().click({ timeout: 8000 }); await p.waitForTimeout(400); await p.getByText("Delete", { exact: true }).first().click({ timeout: 8000 }); await p.waitForTimeout(900); }, variants: ["desktop", "phone"] });
  for (const f of ["Open", "Early signals", "Suppressed", "History"]) {
    add({ area: A.signals, name: `anomalies-filter-${f.toLowerCase().replaceAll(' ', "-")}`, route: "/anomalies", state: `Anomalies filter: ${f}`, pre: clickText(new RegExp(`^${f}`)), variants: ["desktop"] });
  }
  add({ area: A.home, name: "overlay-sidebar-collapsed", route: "/", state: "Sidebar collapsed", pre: async (p) => { await p.getByRole("button", { name: /collapse/i }).first().click({ timeout: 6000 }); await p.waitForTimeout(600); }, variants: ["desktop"] });
  return { entries, skipped };
}

export async function captureQa({
  databaseUrl,
}: {
  databaseUrl: string;
}): Promise<void> {
  const refs = await lookups({ databaseUrl });
  // Interactive shots consume one-time state (the welcome card / tour): reset it.
  const { client } = await signInSession();
  const loose = client as unknown as { tips: { reset(input: object): Promise<unknown>; resetTour?(input: object): Promise<unknown> } };
  await loose.tips.reset({}).catch(() => {});
  await loose.tips.resetTour?.({}).catch(() => {});
  const links = client as unknown as { triage: { createWallLink(input: object): Promise<{ token: string }> } };
  const wall: { dashboard?: string; home?: string } = {};
  if (refs.ids.dashboard) wall.dashboard = await links.triage.createWallLink({ name: "QA dashboard wall", view: "dashboards.dashboard", scope: { kind: "dashboard", dashboardId: refs.ids.dashboard } }).catch(() => {}).then((l) => l?.token);
  wall.home = await links.triage.createWallLink({ name: "QA home wall", view: "home", scope: { kind: "systems", systemIds: refs.systemIds } }).catch(() => {}).then((l) => l?.token);
  const { entries, skipped } = build(refs, wall);
  await mkdir(QA_OUT_DIR, { recursive: true });
  const runner = await createRunner({
    limited: { email: "priya@acme.dev", password: "Checkstack-Demo-2026" },
  });
  try {
    await runner.shoot(entries);
  } finally {
    await writeFile(path.join(QA_OUT_DIR, "skipped.json"), JSON.stringify(skipped, null, 1));
    await runner.close();
  }
   
  console.log(`QA: ${runner.records.length} shots, ${runner.failed.length} failed, ${skipped.length} skipped`);
}
