import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { extractErrorMessage } from "@checkstack/common";
import type { CheckstackClient } from "@checkstack/sdk";
import { REPO_ROOT } from "../config.ts";
import type { HealthProfile } from "../scenario.ts";
import { signInSession } from "./client.ts";
import { seedProblems } from "./qa-stories.ts";
import { createSeedDb } from "./db.ts";
import { seedHistory } from "./history.ts";
import type { RunnableCheck } from "./entities.ts";

/**
 * Extra demo data for the pre-1.0 visual QA run (`SHOTS_SET=qa`): everything the
 * regular screenshot world leaves empty (more health-check strategies, problems
 * of every kind, automation runs, connections, more users and roles, ...).
 * Every step is best effort: a failure is logged and the run goes on, so one
 * strategy whose schema changed never blocks the whole inventory.
 */

async function step({ name, run }: { name: string; run: () => Promise<unknown> }): Promise<void> {
  try {
    await run();
     
    console.log(`    qa seed ok: ${name}`);
  } catch (error) {
     
    console.warn(`    qa seed FAILED: ${name}: ${extractErrorMessage(error).slice(0, 300)}`);
  }
}

interface ExtraCheck {
  name: string;
  strategyId: string;
  config: Record<string, unknown>;
  profile: HealthProfile;
  latency: number;
}

const T = { timeout: 5000 };
const EXTRA_CHECKS: readonly ExtraCheck[] = [
  { name: "Bastion SSH", strategyId: "healthcheck-ssh.ssh", config: { ...T, host: "bastion.acme.dev", port: 22, username: "monitor" }, profile: "solid", latency: 80 },
  { name: "Orders MySQL", strategyId: "healthcheck-mysql.mysql", config: { ...T, host: "mysql.internal", port: 3306, database: "orders", user: "monitor", password: "demo", ssl: false, sslRejectUnauthorized: true, trustCheckstackCertificates: false }, profile: "degraded", latency: 40 },
  { name: "Mail relay SMTP", strategyId: "healthcheck-smtp.smtp", config: { ...T, host: "smtp.acme.dev", port: 587, security: "starttls", ehloName: "checkstack.acme.dev", allowInsecureAuth: false, verifyCertificate: true, trustCheckstackCertificates: false }, profile: "solid", latency: 220 },
  { name: "Support inbox IMAP", strategyId: "healthcheck-imap.imap", config: { ...T, host: "imap.acme.dev", port: 993, security: "tls", allowInsecureAuth: false, verifyCertificate: true, trustCheckstackCertificates: false }, profile: "flapping", latency: 300 },
  { name: "Directory LDAP", strategyId: "healthcheck-ldap.ldap", config: { ...T, host: "ldap.acme.dev", port: 636, security: "ldaps", allowInsecureBind: false, verifyCertificate: true, trustCheckstackCertificates: false }, profile: "solid", latency: 60 },
  { name: "Events MQTT broker", strategyId: "healthcheck-mqtt.mqtt", config: { ...T, host: "mqtt.acme.dev", port: 8883, tls: true, allowInsecureAuth: false, verifyCertificate: true, trustCheckstackCertificates: false }, profile: "fast", latency: 25 },
  { name: "Live updates WebSocket", strategyId: "healthcheck-websocket.websocket", config: { ...T, url: "wss://live.acme.dev/socket", subprotocols: [], headers: [], verifyCertificate: true, trustCheckstackCertificates: false }, profile: "recent-outage", latency: 120 },
  { name: "Core switch SNMP", strategyId: "healthcheck-snmp.snmp", config: { ...T, host: "switch.acme.dev", port: 161, version: "2c", community: "public", v3SecurityLevel: "noAuthNoPriv" }, profile: "solid", latency: 35 },
  { name: "Domain registration", strategyId: "healthcheck-domain.domain", config: { ...T }, profile: "solid", latency: 400 },
  { name: "Game server RCON", strategyId: "healthcheck-rcon.rcon", config: { ...T, host: "game.acme.dev", port: 25_575, password: "demo" }, profile: "degraded", latency: 90 },
  { name: "Nightly backup job", strategyId: "healthcheck-push.push", config: { ...T, schedule: "interval", everyMinutes: 1440, timezone: "UTC", graceSeconds: 600, alertBeforeFirstPing: false, expectStartPing: false, maxRunSeconds: 3600 }, profile: "recent-outage", latency: 0 },
  { name: "Cluster API", strategyId: "healthcheck-kubernetes.kubernetes", config: { ...T, authMode: "in-cluster" }, profile: "solid", latency: 150 },
  { name: "Build server", strategyId: "healthcheck-jenkins.jenkins", config: { ...T, baseUrl: "https://ci.acme.dev", username: "monitor", apiToken: "demo" }, profile: "degraded", latency: 350 },
  { name: "Docker host container", strategyId: "healthcheck-container.container", config: { ...T, endpoint: "tcp://docker.acme.dev:2375", container: "api" }, profile: "solid", latency: 70 },
  { name: "Inbox POP3", strategyId: "healthcheck-pop3.pop3", config: { ...T, host: "pop.acme.dev", port: 995, security: "tls", allowInsecureAuth: false, verifyCertificate: true, trustCheckstackCertificates: false }, profile: "solid", latency: 200 },
  { name: "Customer journey (browser)", strategyId: "healthcheck-browser.browser", config: { timeout: 60_000, device: "desktop", stepTimeoutMs: 10_000, retryOnFailure: false, screenshots: "failure", blockTrackers: true, trustCheckstackCertificates: false }, profile: "flapping", latency: 2400 },
  { name: "Inline script check", strategyId: "healthcheck-script.script", config: { ...T }, profile: "solid", latency: 15 },
];

async function seedExtraChecks({ client, databaseUrl }: { client: CheckstackClient; databaseUrl: string }): Promise<void> {
  const { systems } = await client.catalog.listSystems();
  const environments = await client.catalog.listEnvironments();
  const prod = environments.find((e) => e.name === "production");
  const target = (name: string) => systems.find((s) => s.name === name);
  const hosts = ["postgres-primary", "cdn-edge", "search-service", "notifications-worker", "auth-service", "redis-cache", "web-storefront"];
  const created: RunnableCheck[] = [];
  let n = 0;
  for (const spec of EXTRA_CHECKS) {
    n++;
    const system = target(hosts[n % hosts.length] as string);
    if (!system || !prod) continue;
    await step({
      name: `check ${spec.name}`,
      run: async () => {
        const cfg = await client.healthcheck.createAndAssign({
          configuration: { name: spec.name, strategyId: spec.strategyId, config: spec.config, intervalSeconds: 300 },
          systemId: system.id,
          enabled: false,
        });
        created.push({
          configurationId: cfg.id,
          systemId: system.id,
          environmentIds: [prod.id],
          healthProfile: spec.profile,
          baseLatencyMs: spec.latency,
          intervalSeconds: 300,
          shape: { strategyId: spec.strategyId, config: spec.config },
        });
      },
    });
  }
  const { db, close } = createSeedDb({ databaseUrl });
  try {
    await step({ name: "history of extra checks", run: () => seedHistory({ db, checks: created, slos: [] }) });
    const { schema } = await import("./db.ts");
    await db.update(schema.systemHealthChecks).set({ enabled: true });
  } finally {
    await close();
  }
}

async function seedAutomations({ client }: { client: CheckstackClient }): Promise<void> {
  const { systems } = await client.catalog.listSystems();
  const checkout = systems.find((s) => s.name === "checkout-api");
  const groups = await client.catalog.listGroups();
  const payments = groups.find((g) => g.name === "Payments") ?? groups[0];
  const apps = await client.auth.getApplications();
  const runAs = apps.find((a) => a.name === "Automation runner")?.id;
  if (!runAs) throw new Error("Seed application Automation runner is missing");
  const defs = [
    {
      name: "Tag systems after an incident",
      description: "Writes the last incident into every affected system's metadata.",
      group: "Catalog",
      definition: {
        name: "Tag systems after an incident",
        triggers: [{ event: "incident.incident_opened", config: { minSeverity: "minor" }, ...(payments ? { target: { groups: [payments.id] } } : {}) }],
        conditions: [],
        actions: [{ id: "record", enabled: true, continue_on_error: false, action: "catalog.update_metadata", config: { systemId: checkout?.id ?? "x", strategy: "merge", metadata: { last_incident_id: "{{ trigger.payload.incidentId }}" } } }],
        mode: "single", concurrency_scope: "automation", max_runs: 10,
      },
    },
    {
      name: "Broken automation (references a missing system)",
      description: "Fails on purpose, to show a failed run.",
      group: "Reliability",
      definition: {
        name: "Broken automation (references a missing system)",
        triggers: [{ event: "incident.incident_opened", config: { minSeverity: "minor" }, ...(payments ? { target: { groups: [payments.id] } } : {}) }],
        conditions: [],
        actions: [{ id: "record", enabled: true, continue_on_error: false, action: "catalog.update_metadata", config: { systemId: "00000000-0000-0000-0000-000000000000", strategy: "merge", metadata: { a: "b" } } }],
        mode: "single", concurrency_scope: "automation", max_runs: 10,
      },
    },
  ];
  for (const d of defs) {
    await step({
      name: `automation ${d.name}`,
      run: async () => {
        const a = await client.automation.createAutomation({ name: d.name, description: d.description, group: d.group, status: "enabled", runAs, definition: d.definition as never });
        for (let i = 0; i < 3; i++) {
          await step({ name: `run ${i}`, run: () => client.automation.manualRun({ automationId: a.id, payload: { incidentId: crypto.randomUUID(), systemIds: checkout ? [checkout.id] : [], severity: "error" } } as never) });
        }
      },
    });
  }
}

async function seedConnections({ client }: { client: CheckstackClient }): Promise<void> {
  const tries: { providerId: string; name: string; config: Record<string, unknown> }[] = [
    { providerId: "integration-jira.jira", name: "Acme Jira Cloud", config: { baseUrl: "https://acme.atlassian.invalid", email: "ops@acme.dev", apiToken: "demo-token" } },
    { providerId: "integration-teams.teams", name: "Ops Teams channel", config: { tenantId: "11111111-2222-3333-4444-555555555555", clientId: "66666666-7777-8888-9999-000000000000", clientSecret: "demo-secret" } },
    { providerId: "integration-webex.webex", name: "Incident room (Webex)", config: { botToken: "demo-token", roomId: "demo-room" } },
    { providerId: "oncall-goalert.goalert", name: "GoAlert (legacy)", config: { baseUrl: "https://goalert.acme.invalid", apiKey: "demo-token" } },
  ];
  for (const t of tries) await step({ name: `connection ${t.name}`, run: () => client.integration.createConnection(t as never) });
}

async function seedPeople({ client }: { client: CheckstackClient }): Promise<void> {
  const { AUTH_BASE, PUBLIC_ORIGIN } = await import("../config.ts");
  const people = [
    { name: "Nora Haddad", email: "nora@acme.dev", role: "viewer" },
    { name: "Ben Fischer", email: "ben@acme.dev", role: "editor" },
    { name: "Ines Costa", email: "ines@acme.dev", role: "admin" },
    { name: "Omar Said", email: "omar@acme.dev", role: "" },
  ];
  const ids: string[] = [];
  for (const p of people) {
    await step({
      name: `user ${p.email}`,
      run: async () => {
        const res = await fetch(`${AUTH_BASE}/sign-up/email`, { method: "POST", headers: { "content-type": "application/json", origin: PUBLIC_ORIGIN }, body: JSON.stringify({ name: p.name, email: p.email, password: "Checkstack-Demo-2026" }) });
        if (!res.ok) throw new Error(await res.text());
        const id = ((await res.json()) as { user: { id: string } }).user.id;
        ids.push(id);
        await client.auth.updateUserRoles({ userId: id, roles: p.role ? [p.role] : [] });
      },
    });
  }
  await step({ name: "verify emails", run: () => client.auth.markEmailVerified({ userIds: ids }) });
}

async function seedMisc({ client, adminUserId }: { client: CheckstackClient; adminUserId: string }): Promise<void> {
  void adminUserId;
  const { systems } = await client.catalog.listSystems();
  const sys = (n: string) => systems.find((s) => s.name === n)?.id;
  await step({ name: "secrets", run: async () => {
    for (const [name, description] of [["SLACK_WEBHOOK_URL", "Incoming webhook for #ops-alerts"], ["STRIPE_API_KEY", "Read-only key used by the payments probes"], ["SSH_BASTION_KEY", "Key for the bastion health check"]] as const) {
      await client.secrets.createSecret({ name, value: "demo-value-not-a-real-secret", description }).catch(() => {});
    }
  } });
  await step({ name: "incidents", run: async () => {
    const id = sys("search-service");
    if (!id) return;
    const inc = await client.incident.createIncident({ title: "Search results stale after index rebuild", description: "Some products are missing from results.", severity: "minor", systemIds: [id], initialMessage: "We are looking into stale search results." });
    await client.incident.addUpdate({ incidentId: inc.id, message: "Rebuild finished; results are fresh again.", statusChange: "resolved" });
    const crit = sys("postgres-primary");
    if (crit) await client.incident.createIncident({ title: "Database failover in progress", description: "Primary failed over to the replica.", severity: "critical", systemIds: [crit], initialMessage: "Failover started automatically." });
  } });
  await step({ name: "maintenance", run: async () => {
    const id = sys("cdn-edge");
    if (!id) return;
    const h = 3_600_000;
    await client.maintenance.createMaintenance({ title: "CDN configuration rollout", description: "Rolling config change, no downtime expected.", startAt: new Date(Date.now() - h), endAt: new Date(Date.now() + h), systemIds: [id] });
  } });
  await step({ name: "wall links", run: async () => {
    await client.triage.createWallLink({ name: "NOC wall (all systems)", view: "home", scope: { kind: "systems", systemIds: systems.slice(0, 6).map((s) => s.id) } } as never);
  } });
}

/** Long names, many chips, long lists: the layout stress data of the QA set. */
export const LONG_SYSTEM_NAME =
  "Customer-facing global edge delivery and API gateway network for the EMEA-and-APAC regions (primary, blue/green, canary)";

async function seedExtremes({ client }: { client: CheckstackClient }): Promise<void> {
  const loose = client as unknown as {
    catalog: {
      createSystem(i: object): Promise<{ id: string }>;
      createGroup(i: object): Promise<{ id: string }>;
      createEnvironment(i: object): Promise<{ id: string }>;
      addSystemToGroup(i: object): Promise<unknown>;
      setSystemEnvironments?(i: object): Promise<unknown>;
    };
  };
  const longDescription =
    "This description is deliberately far too long for a single line: it describes the ownership model, the escalation path, the runbooks, the deploy cadence and every dependency of the system in one unbroken paragraph so that wrapping, clamping and tooltips can be judged. ".repeat(3);
  let long: { id: string } | undefined;
  await step({ name: "long system", run: async () => { long = await loose.catalog.createSystem({ name: LONG_SYSTEM_NAME, description: longDescription }); } });
  await step({ name: "bulk systems", run: async () => {
    for (let i = 1; i <= 36; i++) await loose.catalog.createSystem({ name: `Bulk service ${String(i).padStart(2, "0")}`, description: `Generated service number ${i} for long-list layouts` });
  } });
  await step({ name: "many groups on one system", run: async () => {
    const names = ["Customer-facing platform services and every shared edge component in all regions", ...Array.from({ length: 13 }, (_, i) => `Team group ${i + 1}`)];
    for (const name of names) {
      const g = await loose.catalog.createGroup({ name });
      if (long) await loose.catalog.addSystemToGroup({ groupId: g.id, systemId: long.id });
    }
  } });
  await step({ name: "many environments on one system", run: async () => {
    const ids: string[] = [];
    for (const name of ["Production EU", "Production US", "Production APAC", "Integration", "Preview", "Load test", "Disaster recovery", "Customer sandbox"]) {
      const env = await loose.catalog.createEnvironment({ name });
      ids.push(env.id);
    }
    if (long && loose.catalog.setSystemEnvironments) await loose.catalog.setSystemEnvironments({ systemId: long.id, environmentIds: ids });
  } });
  await step({ name: "long incident", run: async () => {
    if (!long) return;
    await client.incident.createIncident({
      title: "Elevated error rates and intermittent timeouts across the global edge delivery network affecting checkout, search and account pages in several regions at once",
      description: longDescription,
      severity: "major",
      systemIds: [long.id],
      initialMessage: longDescription,
    });
  } });
}

/** One team notification channel, so its editor route has a record to open. */
export async function seedTeamChannel({ client }: { client: CheckstackClient }): Promise<void> {
  const loose = client as unknown as {
    auth: { getTeams(i: object): Promise<{ id: string }[] | { teams: { id: string }[] }> };
    notification: { createTeamChannel(i: object): Promise<unknown>; listTeamChannels(i: object): Promise<unknown[] | { channels: unknown[] }> };
  };
  await step({ name: "team channel", run: async () => {
    const res = await loose.auth.getTeams({});
    const teams = Array.isArray(res) ? res : res.teams;
    const team = teams[0];
    if (!team) return;
    const existing = await loose.notification.listTeamChannels({ teamId: team.id });
    if ((Array.isArray(existing) ? existing : existing.channels).length > 0) return;
    // A shared mailbox needs no DNS lookup, unlike a webhook URL (blocked in the sandbox).
    await loose.notification.createTeamChannel({ teamId: team.id, strategyQualifiedId: "notification-smtp.smtp", name: "payments-oncall@acme.dev", address: { email: "payments-oncall@acme.dev" } });
  } });
}

export async function seedQa({ databaseUrl }: { databaseUrl: string }): Promise<void> {
  const { client } = await signInSession();
  const profile = await client.auth.getCurrentUserProfile();
  await seedExtraChecks({ client, databaseUrl });
  await seedMisc({ client, adminUserId: profile.id });
  await seedConnections({ client });
  // The demo people sign up themselves, which a new installation does not allow.
  await client.auth.setRegistrationStatus({ allowRegistration: true });
  await seedPeople({ client });
  await seedExtremes({ client });
  await seedTeamChannel({ client });
  await seedAutomations({ client });
  // Last: the stories name the streams, runs and automations seeded above.
  await step({ name: "problems", run: () => seedProblems({ databaseUrl, adminUserId: profile.id }) });
  await mkdir(path.join(REPO_ROOT, ".screenshots"), { recursive: true });
  await writeFile(path.join(REPO_ROOT, ".screenshots", "qa-seeded.json"), JSON.stringify({ at: new Date().toISOString() }));
}
