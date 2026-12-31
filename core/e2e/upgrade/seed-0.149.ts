/**
 * Fills a REAL 0.149.0 instance through its own API with one realistic object
 * of every kind an installation can hold. Nothing here uses this branch's
 * contracts: the data is written by the code that wrote customers' data.
 *
 * Every step must succeed. A step that fails means the fixture no longer
 * matches the released image, never something to skip.
 */
import { z } from "zod";
import type { Pod, Stack } from "./stack";
import type { Upstream } from "./upstream";
import { createClient, signIn } from "./client";
import { CLASHING, installPlugin, NOTES, PLUGIN_CONFIG, pluginState } from "./installed-plugins";
import { seedRedisQueue, type QueueSeed } from "./queue-leftovers";

export const ADMIN = { name: "Ada Admin", email: "ada@example.com", password: "Upgrade-Test-1!" };
export const MEMBER = { name: "Max Member", email: "max@example.com", password: "Upgrade-Test-2!" };
export const OPERATOR = { name: "Olga Operator", email: "olga@example.com", password: "Upgrade-Test-3!" };

const idSchema = z.object({ id: z.string() });
const created = (value: unknown): string => idSchema.parse(value).id;

export const LDAP_CA = "-----BEGIN CERTIFICATE-----upgrade-test-----END CERTIFICATE-----";
export const WAITED_HOOK = "/hook/waited";

export interface Seeded {
  adminHeaders: Record<string, string>;
  /** `Authorization` header of an API application created on the old release. */
  applicationHeaders: Record<string, string>;
  /** `Authorization` header of a telemetry shipper configured on the old release. */
  logPush: { token: string };
  metricPush: { token: string };
  tracePush: { token: string };
  satellite: { id: string; clientId: string; token: string };
  ids: Record<string, string>;
  webhookPath: string;
  queue: QueueSeed;
}

/** The custom role of the seed: one of the three split role rules, one renamed rule, one removed rule. */
export const CUSTOM_ROLE_RULES = [
  "catalog.system.read",
  "healthcheck.healthcheck.read",
  "healthcheck.healthcheck.status.read",
  "incident.incident.read",
  "incident.incident.manage",
  "dependency.map.read",
  "secrets.secret.use.manage",
  "secrets.secret.read",
  "gitops.secret.read",
  "catalog.view.read",
  "queue-bullmq.queue-bullmq.read",
];

export async function seedOld({
  pod,
  image,
  stack,
  upstream,
}: {
  pod: Pod;
  image: string;
  stack: Stack;
  upstream: Upstream;
}): Promise<Seeded> {
  const { baseUrl } = pod;
  const ids: Record<string, string> = {};
  const anonymous = createClient({ baseUrl, headers: {} });
  await anonymous.call({ path: "auth/completeOnboarding", input: ADMIN });
  const admin = await signIn({ baseUrl, email: ADMIN.email, password: ADMIN.password });
  const call = (path: string, input?: unknown): Promise<unknown> => admin.call({ path, input });
  const profile = z.object({ id: z.string() }).loose().parse(await call("auth/getCurrentUserProfile"));
  ids.admin = profile.id;

  // --- Platform: queue on Redis, retention, theme, registration -------------
  await call("queue/updateConfiguration", {
    pluginId: "bullmq",
    config: { host: "host.docker.internal", port: stack.redisPort, keyPrefix: "checkstack-prod:", concurrency: 10 },
  });
  await call("queue/updateLagThresholds", { warningThreshold: 150, criticalThreshold: 900 });
  await call("cache/updateConfiguration", {
    pluginId: "redis",
    config: { host: "host.docker.internal", port: stack.redisPort, db: 1 },
  });
  // Operators restart after switching the queue; triggers register on that boot.
  await pod.restart();
  await pod.ready();
  await call("theme/setTheme", { theme: "dark" });
  await call("auth/setRegistrationStatus", { allowRegistration: false });
  await call("notification/setRetentionSettings", { retentionDays: 45, enabled: true });
  await call("tips/dismiss", { tipId: "dashboard.welcome" });

  // --- Secrets --------------------------------------------------------------
  await call("secrets/setSecret", { name: "PAYMENTS_TOKEN", value: "s3cr3t-payments", description: "Payments API" });
  await call("gitops/createSecret", { name: "GIT_TOKEN", value: "s3cr3t-git", description: "From the GitOps page" });

  // --- Users, roles, teams, applications -------------------------------------
  ids.member = z.object({ userId: z.string() }).or(idSchema.transform((v) => ({ userId: v.id })))
    .parse(await call("auth/createCredentialUser", MEMBER)).userId;
  ids.operator = z.object({ userId: z.string() }).or(idSchema.transform((v) => ({ userId: v.id })))
    .parse(await call("auth/createCredentialUser", OPERATOR)).userId;
  await call("auth/createRole", {
    name: "Incident desk",
    description: "Custom role made on 0.149",
    accessRules: CUSTOM_ROLE_RULES,
  });
  const roles = z.array(z.object({ id: z.string(), name: z.string() }).loose()).parse(await call("auth/getRoles"));
  ids.customRole = roles.find((role) => role.name === "Incident desk")?.id ?? "";
  await call("auth/updateUserRoles", { userId: ids.operator, roles: [ids.customRole] });
  ids.team = created(await call("auth/createTeam", { name: "Payments", description: "Owns payments" }));
  await call("auth/addUserToTeam", { teamId: ids.team, userId: ids.member });
  await call("auth/addTeamManager", { teamId: ids.team, userId: ids.operator });
  await call("auth/setCreateGrant", { objectType: "catalog.system", teamId: ids.team, allowed: true });

  const application = z
    .object({ application: z.object({ id: z.string() }).loose(), secret: z.string() })
    .parse(await call("auth/createApplication", { name: "ci-bot", description: "Deploy pipeline" }));
  ids.application = application.application.id;
  await call("auth/updateApplication", { id: ids.application, roles: ["admin"] });
  await stack.sql({
    // Identities of people who signed in through the providers configured below.
    text: `insert into plugin_auth.account (id, account_id, provider_id, user_id, created_at, updated_at) values
      ('acc-ldap', 'cn=max,dc=example,dc=com', 'ldap', '${ids.member}', now(), now()),
      ('acc-saml', '_transient-0c1f9a', 'saml', '${ids.operator}', now(), now())`,
  });

  // --- Sign-in providers -----------------------------------------------------
  await call("auth/updateStrategy", {
    id: "ldap",
    enabled: true,
    config: {
      url: "ldap://ldap.example.com:389",
      bindDN: "cn=admin,dc=example,dc=com",
      bindPassword: "ldap-pass",
      baseDN: "dc=example,dc=com",
      searchFilter: "(uid={0})",
      groupMapping: {
        enabled: true,
        mappings: [{ directoryGroup: "cn=staff,dc=example,dc=com", checkstackRole: "users" }],
        defaultRole: "users",
      },
      linkExistingAccountsByEmail: true,
      // Below the top level behind an optional group: 0.x stored it in the clear.
      tlsOptions: { rejectUnauthorized: true, ca: LDAP_CA },
    },
  });
  await call("auth/updateStrategy", {
    id: "saml",
    enabled: true,
    config: {
      idpEntityId: "https://idp.example.com",
      idpSingleSignOnUrl: "https://idp.example.com/sso",
      idpCertificate: "MIICdummy",
      spEntityId: "checkstack",
      linkExistingAccountsByEmail: true,
    },
  });

  // --- Catalog ----------------------------------------------------------------
  ids.production = created(
    await call("catalog/createEnvironment", { name: "Production", metadata: { baseUrl: upstream.url } }),
  );
  ids.staging = created(await call("catalog/createEnvironment", { name: "Staging", metadata: { baseUrl: upstream.url } }));
  ids.group = created(await call("catalog/createGroup", { name: "Core services" }));
  ids.checkout = created(
    await call("catalog/createSystem", {
      name: "Checkout API",
      description: "Takes orders",
      metadata: { owner: "payments" },
      teamId: ids.team,
    }),
  );
  ids.database = created(await call("catalog/createSystem", { name: "Orders database" }));
  ids.privateSystem = created(await call("catalog/createSystem", { name: "Secret project", teamId: ids.team }));
  await call("auth/setObjectPublic", { objectType: "catalog.system", objectId: ids.privateSystem, isPublic: false });
  await call("catalog/addSystemToGroup", { groupId: ids.group, systemId: ids.checkout });
  await call("catalog/setSystemEnvironments", {
    systemId: ids.checkout,
    environmentIds: [ids.production, ids.staging],
  });
  await call("catalog/addSystemContact", { systemId: ids.checkout, type: "user", userId: ids.member, label: "On-call" });
  await call("catalog/addSystemContact", { systemId: ids.checkout, type: "mailbox", email: "team@example.com" });
  await call("catalog/addSystemLink", { systemId: ids.checkout, label: "Runbook", url: "https://example.com/runbook" });
  await call("catalog/createView", { name: "My view", configuration: { filter: "x" } });
  await call("auth/writeRelation", {
    objectType: "catalog.system",
    objectId: ids.database,
    teamId: ids.team,
    relation: "viewer",
  });
  ids.dependency = created(
    await call("dependency/createDependency", {
      sourceSystemId: ids.checkout,
      targetSystemId: ids.database,
      impactType: "critical",
      transitive: true,
      label: "reads orders",
    }),
  );
  await call("dependency/saveNodePositions", { positions: [{ systemId: ids.checkout, x: 10, y: 20 }] });

  // --- Satellite ---------------------------------------------------------------
  const satellite = z
    .object({ satellite: z.object({ id: z.string() }).loose(), token: z.string() })
    .parse(await call("satellite/createSatellite", { name: "Edge Frankfurt", region: "eu-central", tags: { site: "fra" } }));
  ids.satellite = satellite.satellite.id;

  // --- Health checks -------------------------------------------------------------
  ids.httpCheck = created(
    await call("healthcheck/createConfiguration", {
      name: "Checkout HTTP",
      strategyId: "healthcheck-http.http",
      // Secret credentials plus a field above a limit that 1.0 introduced.
      config: { timeout: 700_000, authType: "token", authToken: "bearer-secret" },
      intervalSeconds: 30,
      collectors: [
        {
          id: "col-http",
          collectorId: "healthcheck-http.request",
          config: { url: "{{ environment.baseUrl }}/ok", method: "GET", timeout: 5000 },
          assertions: [
            { field: "statusCode", operator: "equals", value: 200 },
            { field: "body", jsonPath: "$.status", operator: "equals", value: "up" },
            // Passes on 0.149 although the path does not exist.
            { field: "body", jsonPath: "$.error", operator: "notEquals", value: "fatal" },
          ],
        },
      ],
    }),
  );
  await call("healthcheck/associateSystem", {
    systemId: ids.checkout,
    body: {
      configurationId: ids.httpCheck,
      stateThresholds: {
        mode: "consecutive",
        healthy: { minSuccessCount: 3 },
        degraded: { minFailureCount: 2 },
        unhealthy: { minFailureCount: 4 },
      },
      includeLocal: true,
      satelliteIds: [ids.satellite],
    },
  });
  ids.flakyCheck = created(
    await call("healthcheck/createConfiguration", {
      name: "Database probe",
      strategyId: "healthcheck-http.http",
      config: { timeout: 5000 },
      intervalSeconds: 10,
      collectors: [
        {
          id: "col-flaky",
          collectorId: "healthcheck-http.request",
          config: { url: `${upstream.url}/flaky`, method: "GET" },
          assertions: [{ field: "statusCode", operator: "equals", value: 200 }],
        },
      ],
    }),
  );
  await call("healthcheck/associateSystem", {
    systemId: ids.database,
    body: {
      configurationId: ids.flakyCheck,
      stateThresholds: { mode: "window", windowSize: 5, degraded: { minFailureCount: 1 }, unhealthy: { minFailureCount: 2 } },
      includeLocal: true,
    },
  });
  ids.scriptCheck = created(
    await call("healthcheck/createConfiguration", {
      name: "Script probe",
      strategyId: "healthcheck-script.script",
      config: { timeout: 20_000 },
      intervalSeconds: 60,
      collectors: [
        {
          id: "col-script",
          collectorId: "healthcheck-script.inline-script",
          config: {
            script:
              'import { defineHealthCheck } from "@checkstack/sdk/healthcheck";\nexport default defineHealthCheck({ success: true, value: 7 });',
            secretEnv: { PAYMENTS: "${{ secrets.PAYMENTS_TOKEN }}" },
          },
        },
      ],
    }),
  );
  await call("healthcheck/associateSystem", {
    systemId: ids.checkout,
    body: { configurationId: ids.scriptCheck, includeLocal: true },
  });
  await call("healthcheck/updateRetentionConfig", {
    systemId: ids.checkout,
    configurationId: ids.httpCheck,
    retentionConfig: { rawRetentionDays: 14, hourlyRetentionDays: 60, dailyRetentionDays: 400 },
  });
  await call("anomaly/updateAnomalyAssignmentConfig", {
    systemId: ids.checkout,
    configurationId: ids.httpCheck,
    config: { enabled: true, sensitivity: 2.5, notify: true },
  });
  await call("anomaly/muteAnomalyNotification", { systemId: ids.checkout, fieldPath: "latencyMs" });

  // --- SLO ------------------------------------------------------------------------
  ids.slo = created(
    await call("slo/createObjective", {
      systemId: ids.checkout,
      healthCheckConfigurationId: ids.httpCheck,
      target: 99.9,
      windowDays: 30,
      burnRateThresholds: { warningPercent: 50, criticalPercent: 80, fastBurnMultiplier: 10 },
    }),
  );

  // --- Notifications ----------------------------------------------------------------
  await call("notification/updateDeliveryStrategy", {
    strategyId: "notification-webhook.webhook",
    enabled: true,
    config: { timeoutSeconds: 10 },
  });
  await call("notification/updateDeliveryStrategy", {
    strategyId: "notification-smtp.smtp",
    enabled: true,
    config: { host: "smtp.example.invalid", port: 587, username: "mailer", password: "smtp-pass", fromAddress: "ops@example.invalid" },
    layoutConfig: { primaryColor: "#3b82f6", footerText: "Acme operations" },
  });
  await call("notification/updateDeliveryStrategy", {
    strategyId: "notification-backstage.backstage",
    enabled: true,
    config: { baseUrl: "https://backstage.example.invalid", token: "bs-token", defaultEntityPrefix: "user:default/" },
  });
  const webhookPath = "/hook/ada";
  await call("notification/setUserDeliveryPreference", {
    strategyId: "notification-webhook.webhook",
    enabled: true,
    userConfig: { url: `${upstream.url}${webhookPath}`, signingSecret: "sign-me" },
  });
  const groups = z
    .array(z.object({ id: z.string() }).loose())
    .parse(await call("notification/getGroups"))
    .map((group) => group.id)
    .filter((id) => id.includes(ids.checkout ?? "") || id.includes(ids.group ?? "") || id.includes(ids.database ?? ""));
  if (groups.length === 0) throw new Error("the old release offers no subscription groups");
  for (const groupId of groups) await call("notification/subscribe", { groupId });
  ids.subscriptions = String(groups.length);

  // --- Integrations -------------------------------------------------------------------
  ids.jira = created(
    await call("integration/createConnection", {
      providerId: "integration-jira.jira",
      name: "Acme Jira",
      config: { baseUrl: `${upstream.url}/jira`, email: "bot@example.com", apiToken: "jira-token" },
    }),
  );
  ids.ai = created(
    await call("integration/createConnection", {
      providerId: "ai.openai-compatible",
      name: "Company LLM",
      config: { baseUrl: `${upstream.url}/v1`, apiKey: "sk-old", defaultModel: "gpt-x" },
    }),
  );
  await call("ai/createSkill", {
    name: "Triage",
    description: "How to triage",
    targets: ["chat"],
    systemPrompt: "Use catalog.getSystemContacts and dashboards.setMyHomeDashboard.",
  });

  // --- Automations ---------------------------------------------------------------------
  const runAs = ids.application;
  ids.automation = created(
    await call("automation/createAutomation", {
      name: "Incident webhook",
      group: "Alerts",
      runAs,
      definition: {
        name: "Incident webhook",
        triggers: [{ id: "opened", event: "incident.created" }, { event: "healthcheck.system_degraded", for: { minutes: 1 } }],
        conditions: ["trigger.eventId == 'incident.created' || trigger.event == 'healthcheck.system_degraded'"],
        actions: [
          {
            id: "hook",
            action: "integration-webhook.send",
            config: {
              url: `${upstream.url}/hook/automation`,
              method: "POST",
              authType: "bearer",
              bearerToken: "hook-bearer",
              body: '{"event":"{{ trigger.eventId }}","title":"{{ trigger.payload.title }}"}',
            },
          },
          {
            id: "script",
            action: "integration-script.run_script",
            config: {
              script:
                'import { defineIntegration } from "@checkstack/sdk/integration";\nexport default defineIntegration({ externalId: "TICKET-7" });',
            },
          },
          { id: "log", action: "automation.log", config: { message: "ticket {{ artifacts.script.script_result.externalId }}" } },
        ],
        mode: "queued",
      },
    }),
  );
  ids.numericAutomation = created(
    await call("automation/createAutomation", {
      name: "Slow checkout",
      runAs,
      definition: {
        name: "Slow checkout",
        triggers: [{ event: "automation.numeric_state", config: { field: "latencyMs", above: 100_000 } }],
        actions: [{ id: "log", action: "automation.log", config: { message: "slow" } }],
      },
    }),
  );
  ids.cronAutomation = created(
    await call("automation/createAutomation", {
      name: "Every minute",
      runAs,
      definition: {
        name: "Every minute",
        triggers: [{ event: "automation.interval", config: { intervalSeconds: 20 } }],
        actions: [{ id: "log", action: "automation.log", config: { message: "tick {{ trigger.event }}" } }],
      },
    }),
  );

  // --- Incidents and maintenances -----------------------------------------------------------
  ids.incident = created(
    await call("incident/createIncident", {
      title: "Checkout errors",
      description: "Orders fail",
      severity: "major",
      systemIds: [ids.checkout],
      initialMessage: "Looking into it",
    }),
  );
  await call("incident/addUpdate", {
    incidentId: ids.incident,
    message: "Root cause found",
    statusChange: "identified",
    visibility: "public",
  });
  await call("incident/addLink", { incidentId: ids.incident, label: "Ticket", url: "https://example.com/t/1" });
  ids.resolvedIncident = created(
    await call("incident/createIncident", { title: "Old outage", severity: "critical", systemIds: [ids.database] }),
  );
  await call("incident/resolveIncident", { id: ids.resolvedIncident, message: "Fixed" });
  ids.maintenance = created(
    await call("maintenance/createMaintenance", {
      title: "Database upgrade",
      description: "Planned",
      startAt: new Date(Date.now() + 86_400_000),
      endAt: new Date(Date.now() + 90_000_000),
      systemIds: [ids.database],
    }),
  );
  await call("maintenance/addUpdate", { maintenanceId: ids.maintenance, message: "Announced", visibility: "public" });
  ids.announcement = created(
    await call("announcement/createAnnouncement", {
      title: "Welcome",
      message: "Hello **team**",
      severity: "info",
      visibility: "all",
      displayMode: "both",
      active: true,
    }),
  );

  // --- Telemetry streams and sources -----------------------------------------------------------
  ids.logStream = created(await call("logstream/createStream", { name: "Checkout logs", config: { rawRetentionDays: 5 } }));
  await call("logstream/setSystemLinks", { streamId: ids.logStream, systemIds: [ids.checkout] });
  ids.metricStream = created(await call("metricstream/createStream", { name: "Checkout metrics" }));
  await call("metricstream/setSystemLinks", { streamId: ids.metricStream, systemIds: [ids.checkout] });
  ids.traceStream = created(await call("tracestream/createStream", { name: "Checkout traces" }));
  const pushSource = async ({ type, signal, streamId, name }: { type: string; signal: string; streamId: string; name: string }) => {
    const source = z.object({ id: z.string(), push: z.object({ token: z.string() }).loose() }).loose().parse(
      await call("telemetry/createSource", {
        sourceTypeId: type,
        name,
        config: {},
        bindings: [{ signal, streamId }],
      }),
    );
    return { id: source.id, token: source.push.token };
  };
  const logSource = await pushSource({ type: "logstream.push", signal: "logs", streamId: ids.logStream, name: "Log shipper" });
  const metricSource = await pushSource({
    type: "metricstream.push", signal: "metrics", streamId: ids.metricStream, name: "Metric shipper",
  });
  const traceSource = await pushSource({
    type: "tracestream.push", signal: "traces", streamId: ids.traceStream, name: "Trace shipper",
  });
  ids.scrape = created(
    await call("telemetry/createSource", {
      sourceTypeId: "metricstream.prometheus-scrape",
      name: "Prometheus",
      config: { url: `${upstream.url}/metrics`, bearerToken: "scrape-secret" },
      bindings: [{ signal: "metrics", streamId: ids.metricStream }],
      intervalSeconds: 10,
    }),
  );

  // --- Dashboards ---------------------------------------------------------------------------------
  ids.dashboard = created(
    await call("dashboards/createDashboard", {
      systemId: ids.checkout,
      title: "Checkout",
      visibility: "public",
      tags: ["payments"],
      panels: [
        {
          id: "p1", type: "dashboards.timeseries", title: "Latency", gridPos: { x: 0, y: 0, w: 12, h: 8 },
          queries: [
            { refId: "A", dataSourceId: "healthcheck.metrics", query: { configurationId: ids.httpCheck, metric: "latency" } },
          ],
        },
        { id: "p2", type: "dashboards.text", title: "Note", gridPos: { x: 12, y: 0, w: 12, h: 8 }, options: { markdown: "Hi" } },
      ],
      settings: { timeRange: { from: "now-6h", to: "now" }, refreshSeconds: 60 },
    }),
  );
  ids.homeDashboard = created(
    await call("dashboards/createDashboard", {
      title: "Operations home",
      visibility: "roles",
      visibleRoleIds: ["users", ids.customRole],
      panels: [
        {
          id: "w1", type: "dashboards.widget", gridPos: { x: 0, y: 0, w: 24, h: 6 },
          options: { widgetId: "dashboard.system-health" },
        },
      ],
    }),
  );
  await call("dashboards/setGlobalHomeDashboard", { dashboardId: ids.homeDashboard });
  await call("dashboards/setMyHomeDashboard", { dashboardId: ids.dashboard });

  // --- Status page -------------------------------------------------------------------------------------
  ids.statusPage = created(await call("statuspage/createStatusPage", { title: "Acme status", slug: "acme" }));
  await call("statuspage/updateStatusPage", {
    id: ids.statusPage,
    visibility: "public",
    theme: { brandColorHsl: "210 90% 40%", mode: "light" },
    emailSubscriptionsEnabled: true,
    emailVerificationRequired: false,
    draftLayout: [
      { id: "h", type: "statuspage.heading", config: { text: "Acme", level: 1 } },
      { id: "b", type: "statuspage.banner", config: { systemIds: [ids.checkout, ids.database] } },
      { id: "s", type: "statuspage.systemHealth", config: { items: [{ systemId: ids.checkout, label: "Checkout" }, { systemId: ids.database }], showUptime: true } },
      { id: "g", type: "statuspage.groupStatus", config: { groupId: ids.group } },
      { id: "u", type: "statuspage.uptime", config: { systemId: ids.checkout, days: 30 } },
      { id: "i", type: "statuspage.incidents", config: { systemIds: [ids.checkout], groupIds: [ids.group], limit: 5 } },
      { id: "m", type: "statuspage.maintenance", config: { systemIds: [ids.database] } },
      { id: "a", type: "announcement.announcements", config: {} },
      { id: "l", type: "statuspage.links", config: { links: [{ label: "Site", url: "https://example.com" }] } },
      { id: "t", type: "statuspage.text", config: { markdown: "Thanks" } },
      { id: "d", type: "statuspage.divider", config: {} },
    ],
  });
  await call("statuspage/publishStatusPage", { id: ids.statusPage });
  await anonymous.call({
    path: "statuspage/subscribeToStatusPage",
    input: { slug: "acme", email: "customer@example.com", categories: ["incident", "maintenance", "health"] },
  });

  // --- Script packages ----------------------------------------------------------------------------------
  await call("script-packages/addPackage", { name: "is-odd", version: "3.0.1" });
  await call("script-packages/installNow");

  // --- GitOps --------------------------------------------------------------------------------------------
  ids.gitProvider = created(
    await call("gitops/createProvider", {
      type: "github",
      target: "acme/infra",
      pathPattern: ".checkstack/**/*.yaml",
      baseUrl: `${upstream.url}/gh`,
      authToken: "ghp_old",
      syncInterval: 60,
      deletionPolicy: "orphan",
    }),
  );
  // Creating the provider syncs it. Wait for the last entity, so no upgrade
  // starts in the middle of the first reconcile.
  const provenanceSchema = z.array(z.object({ entityName: z.string(), status: z.string(), errorMessage: z.string().nullable() }).loose());
  const deadline = Date.now() + 90_000;
  for (;;) {
    const rows = provenanceSchema.parse(await call("gitops/listProvenance"));
    if (rows.filter((row) => row.status === "synced").length >= 8) break;
    if (Date.now() > deadline) throw new Error(`GitOps never synced on the old release: ${JSON.stringify(rows)}`);
    await Bun.sleep(1000);
  }

  const automations = z
    .object({ items: z.array(idSchema.extend({ name: z.string() }).loose()) })
    .parse(await call("automation/listAutomations", {}));
  ids.gitAutomation = automations.items.find((row) => row.name === "Git automation")?.id ?? "";
  // The service account is not part of the manifest; it is assigned in the app.
  await call("automation/updateAutomation", { id: ids.gitAutomation, runAs });

  // --- Plugins installed at runtime -------------------------------------------------------------------------
  for (const plugin of [NOTES, CLASHING]) {
    await installPlugin({ admin, plugin: { ...plugin, api: "0.x" }, versioned: false });
    await pluginState({ client: admin, pluginId: plugin.pluginId, add: `from-${plugin.pluginId}` });
    await pluginState({ client: admin, pluginId: plugin.pluginId, config: PLUGIN_CONFIG });
  }

  // Time triggers of automations created above register on the next boot.
  await pod.restart();
  await pod.ready();

  const queue = await seedRedisQueue({
    pod, admin, stack, image, upstream, runAs, systemId: ids.database, versioned: false,
  });

  // A run that waits while the platform is upgraded: its job sits in the queue
  // of the old release and must go on in the new one.
  ids.waitingAutomation = created(
    await call("automation/createAutomation", {
      name: "Follow up later",
      runAs,
      definition: {
        name: "Follow up later",
        triggers: [{ id: "planned", event: "maintenance.created" }],
        actions: [
          { delay: { seconds: 150 } },
          {
            id: "hook",
            action: "integration-webhook.send",
            config: { url: `${upstream.url}${WAITED_HOOK}`, method: "POST", body: '{"after":"the delay"}' },
          },
        ],
      },
    }),
  );
  await call("automation/manualRun", { automationId: ids.waitingAutomation, triggerId: "planned", payload: { title: "Planned" } });

  return {
    adminHeaders: admin.headers,
    applicationHeaders: { authorization: `Bearer ${application.secret}` },
    logPush: { token: logSource.token },
    metricPush: { token: metricSource.token },
    tracePush: { token: traceSource.token },
    satellite: { id: ids.satellite, clientId: ids.satellite, token: satellite.token },
    ids,
    webhookPath,
    queue,
  };
}
