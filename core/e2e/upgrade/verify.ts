/**
 * Asserts that everything the old release held is there and works after an
 * upgrade, with nobody having done anything. It talks to the new release with
 * the credentials issued by the OLD one (the admin's session cookie, an API
 * application, telemetry tokens, a satellite token), because those are what
 * people, pipelines and agents still hold.
 *
 * Every check runs; the failures are reported together. Most of a check is
 * waiting for some schedule, so checks run at the same time; one that depends on
 * another starts after it.
 */
import { extractErrorMessage } from "@checkstack/common";
import { z } from "zod";
import { createClient, signIn, type ApiClient } from "./client";
import { MEMBER, OPERATOR, WAITED_HOOK, type Seeded } from "./seed-0.149";
import type { Upstream } from "./upstream";

export interface CheckResult {
  name: string;
  error?: string;
  /** How long the check took, waiting included. */
  ms?: number;
}

/** Runs named checks and keeps going after a failure. */
export function createChecks() {
  const results: CheckResult[] = [];
  return {
    results,
    check: async (name: string, run: () => Promise<void>): Promise<void> => {
      // Listed in the order the checks start, however long each takes.
      const result: CheckResult = { name };
      results.push(result);
      const startedAt = Date.now();
      try {
        await run();
      } catch (error) {
        result.error = extractErrorMessage(error).slice(0, 1500);
      } finally {
        result.ms = Date.now() - startedAt;
      }
    },
  };
}

export type Checks = ReturnType<typeof createChecks>;

/**
 * Starts checks at once; one that names others in `after` starts when they are
 * done, whether they passed or not. `done` resolves when every one has, and
 * `rest()` names all that were started so far: a check that says something
 * happened once only is judged after them, so a second time had room to show.
 */
export function inParallel({ checks }: { checks: Checks }) {
  const running: Promise<void>[] = [];
  return {
    start: (name: string, run: () => Promise<void>, after: Promise<void>[] = []): Promise<void> => {
      const check =
        after.length === 0
          ? checks.check(name, run)
          : Promise.all(after).then(() => checks.check(name, run));
      running.push(check);
      return check;
    },
    rest: (): Promise<void>[] => [...running],
    done: async (): Promise<void> => {
      await Promise.all(running);
    },
  };
}

export function expectThat(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export async function eventually({
  what,
  timeoutMs = 60_000,
  check,
}: {
  what: string;
  timeoutMs?: number;
  check: () => Promise<boolean>;
}): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      if (await check()) return;
    } catch (error) {
      last = `: ${extractErrorMessage(error).slice(0, 400)}`;
    }
    await Bun.sleep(500);
  }
  throw new Error(`${what} did not happen within ${timeoutMs / 1000} s${last}`);
}

const record = z.record(z.string(), z.unknown());
const rows = z.array(record);
const text = (value: unknown): string => JSON.stringify(value);

/** Push one log line, one metric and one span the way the old shippers do. */
export async function pushTelemetry({
  baseUrl,
  seeded,
  marker,
}: {
  baseUrl: string;
  seeded: Seeded;
  marker: string;
}): Promise<void> {
  const nanos = `${Date.now()}000000`;
  const send = async ({ path, token, body }: { path: string; token: string; body: unknown }) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`${path}: ${response.status} ${body.slice(0, 300)}`);
    }
  };
  const resource = { attributes: [{ key: "service.name", value: { stringValue: "checkout" } }] };
  await send({
    path: "/api/logstream/v1/logs",
    token: seeded.logPush.token,
    body: {
      resourceLogs: [
        {
          resource,
          scopeLogs: [
            { logRecords: [{ timeUnixNano: nanos, severityNumber: 17, severityText: "ERROR", body: { stringValue: marker } }] },
          ],
        },
      ],
    },
  });
  await send({
    path: "/api/logstream/ingest",
    token: seeded.logPush.token,
    body: { lines: [{ message: `${marker} native`, level: "info" }] },
  });
  await send({
    path: "/api/metricstream/v1/metrics",
    token: seeded.metricPush.token,
    body: {
      resourceMetrics: [
        { resource, scopeMetrics: [{ metrics: [{ name: "orders", gauge: { dataPoints: [{ timeUnixNano: nanos, asDouble: 4 }] } }] }] },
      ],
    },
  });
  await send({
    path: "/api/tracestream/v1/traces",
    token: seeded.tracePush.token,
    body: {
      resourceSpans: [
        {
          resource,
          scopeSpans: [
            {
              spans: [
                {
                  traceId: crypto.randomUUID().replaceAll("-", ""),
                  spanId: "eee19b7ec3c1b174",
                  name: "GET /pay",
                  startTimeUnixNano: nanos,
                  endTimeUnixNano: `${Date.now() + 50}000000`,
                  kind: 2,
                },
              ],
            },
          ],
        },
      ],
    },
  });
}

/** Everything that must hold on the new release. */
export async function verifyUpgraded({
  checks,
  baseUrl,
  seeded,
  upstream,
}: {
  checks: Checks;
  baseUrl: string;
  seeded: Seeded;
  upstream: Upstream;
}): Promise<void> {
  const { start, rest, done } = inParallel({ checks });
  const { ids } = seeded;
  const admin = createClient({ baseUrl, headers: seeded.adminHeaders });
  const anonymous = createClient({ baseUrl, headers: {} });
  const call = (path: string, input?: unknown): Promise<unknown> => admin.call({ path, input });
  const upgradedAt = Date.now();
  /** One sign-in per person: the sign-in endpoint is rate limited. */
  const sessions = new Map<string, Promise<ApiClient>>();
  const signedIn = ({ email, password }: { email: string; password: string }): Promise<ApiClient> => {
    const session = sessions.get(email) ?? signIn({ baseUrl, email, password });
    sessions.set(email, session);
    return session;
  };

  // --- Identity and access ---------------------------------------------------
  start("the admin's old session still works", async () => {
    const profile = record.parse(await call("auth/v1/getCurrentUserProfile"));
    expectThat(profile.id === ids.admin, text(profile));
  });
  start("everybody signs in with the old password and keeps their access", async () => {
    const member = await signedIn(MEMBER);
    const operator = await signedIn(OPERATOR);
    for (const [who, client] of Object.entries({ member, operator })) {
      const systems = text(await client.call({ path: "catalog/v1/listSystems", input: {} }));
      expectThat(systems.includes("Checkout API"), `the ${who} no longer sees systems`);
    }
    const rules = z
      .object({ accessRules: z.array(z.string()) })
      .parse(await operator.call({ path: "auth/v1/getMyAccessRules" })).accessRules;
    for (const rule of [
      "incident.incident.manage",
      "dependency.dependency.read",
      "secrets.secret-reference.operate",
      "secrets.secret.read",
      "healthcheck.healthcheck.read",
    ]) {
      expectThat(rules.includes(rule), `the custom role lost ${rule}: ${rules.join(" ")}`);
    }
  });
  start("an untouched Users role became Viewer", async () => {
    const roles = rows.parse(await call("auth/v1/getRoles"));
    expectThat(!roles.some((role) => role.id === "users"), "the Users role is still there");
    const listed = await call("auth/v1/getUsers", {});
    const users = z
      .array(z.object({ id: z.string(), roles: z.array(z.string()) }).loose())
      .parse(Array.isArray(listed) ? listed : record.parse(listed).users);
    expectThat(
      users.find((user) => user.id === ids.member)?.roles.includes("viewer") === true,
      `the member's roles are ${text(users.find((user) => user.id === ids.member))}`,
    );
  });
  start("teams, memberships and grants are kept", async () => {
    const team = text(await call("auth/v1/getTeam", { teamId: ids.team }));
    expectThat(team.includes(ids.member ?? "-") && team.includes(ids.operator ?? "-"), team);
    const relations = text(
      await call("auth/v1/listObjectRelations", { objectType: "catalog.system", objectId: ids.checkout }),
    );
    expectThat(relations.includes(ids.team ?? "-"), relations);
  });
  start("sign-in providers keep their settings and secrets", async () => {
    const strategies = rows.parse(await call("auth/v1/getStrategies"));
    const ldap = strategies.find((strategy) => strategy.id === "ldap");
    expectThat(ldap?.enabled === true && text(ldap.config).includes("ldap.example.com"), text(ldap));
    expectThat(text(ldap.storedSecretFields).includes("bindPassword"), text(ldap.storedSecretFields));
    const saml = strategies.find((strategy) => strategy.id === "saml");
    expectThat(saml?.enabled === true && text(saml.config).includes("idp.example.com"), text(saml));
  });

  // --- Platform settings ------------------------------------------------------
  start("queue, cache and retention settings are kept", async () => {
    const queue = text(await call("queue/v1/getConfiguration"));
    expectThat(queue.includes('"bullmq"') && queue.includes("checkstack-prod:"), queue);
    expectThat(!queue.includes("password"), "the queue password is returned");
    const cache = text(await call("cache/v1/getConfiguration"));
    expectThat(cache.includes('"redis"'), cache);
    const lag = text(await call("queue/v1/getLagStatus"));
    expectThat(lag.includes("150") && lag.includes("900"), lag);
    const retention = record.parse(await call("notification/v1/getRetentionSettings"));
    expectThat(retention.retentionDays === 45, text(retention));
    const registration = record.parse(await call("auth/v1/getRegistrationSettings"));
    expectThat(registration.allowRegistration === false, text(registration));
    expectThat(text(await call("theme/v1/getTheme")).includes("dark"), "the theme is lost");
  });
  start("secrets of both old pages are there", async () => {
    const secrets = text(await call("secrets/v1/listSecrets"));
    expectThat(secrets.includes("PAYMENTS_TOKEN") && secrets.includes("GIT_TOKEN"), secrets);
  });

  // --- Catalog ------------------------------------------------------------------
  start("the catalog is complete", async () => {
    const systems = text(await call("catalog/v1/listSystems", {}));
    for (const name of ["Checkout API", "Orders database", "Git ledger", "Git payments API"]) {
      expectThat(systems.includes(name), `${name} is missing`);
    }
    const own = await signedIn(MEMBER);
    expectThat(
      text(await own.call({ path: "catalog/v1/listSystems", input: {} })).includes("Secret project"),
      "a team member no longer sees the team's private system",
    );
    const contacts = text(await call("catalog/v1/listSystemContacts", { systemId: ids.checkout }));
    expectThat(contacts.includes("team@example.com"), contacts);
    const links = text(await call("catalog/v1/listSystemLinks", { systemId: ids.checkout }));
    expectThat(links.includes("https://example.com/runbook"), links);
    const environments = text(await call("catalog/v1/listSystemEnvironments", { systemId: ids.checkout }));
    expectThat(environments.includes("Production") && environments.includes("Staging"), environments);
    const dependencies = text(await call("dependency/v1/listDependencies"));
    expectThat(dependencies.includes("reads orders"), dependencies);
  });
  start("an on-call contact became an on-call schedule", async () => {
    const schedules = text(await call("oncall/v1/listSchedules"));
    expectThat(schedules.includes("Checkout API"), schedules);
  });
  start("a private system stays hidden from people without a grant", async () => {
    const denied = await anonymous
      .call({ path: "catalog/v1/listSystems", input: {} })
      .then((value) => text(value).includes("Secret project"))
      .catch(() => false);
    expectThat(!denied, "a guest sees a private system");
  });

  // --- Health checks ---------------------------------------------------------------
  const healthy = start("checks run again on every location and stay healthy", async () => {
    await eventually({
      what: "a healthy run of Checkout HTTP in both environments, locally and on the satellite",
      timeoutMs: 120_000,
      check: async () => {
        const history = z
          .object({ runs: z.array(z.object({ status: z.string(), timestamp: z.string(), environmentId: z.string().nullish(), sourceId: z.string().nullish() }).loose()) })
          .loose()
          .parse(await call("healthcheck/v1/getDetailedHistory", { systemId: ids.checkout, configurationId: ids.httpCheck, limit: 50, sortOrder: "desc" }));
        const fresh = history.runs.filter((run) => Date.parse(run.timestamp) > upgradedAt);
        const bad = fresh.find((run) => run.status !== "healthy");
        if (bad) throw new Error(`a run turned ${bad.status}: ${text(bad).slice(0, 900)}`);
        const slices = new Set(fresh.map((run) => `${run.environmentId}/${run.sourceId ?? "local"}`));
        return slices.size >= 4;
      },
    });
  });
  const problemsNamed = start("problems name their environment, not its id", async () => {
    const problems = text(await call("problems/v1/listProblems", { limit: 50 }));
    const titles = [...problems.matchAll(/"title":"([^"]*)"/g)].map((match) => match[1] ?? "");
    const bare = titles.filter((title) => /[0-9a-f]{8}-[0-9a-f]{4}-/.test(title));
    expectThat(bare.length === 0, bare.join("; "));
  }, [healthy]);
  start("every example automation is offered", async () => {
    const templates = text(await call("automation/v1/listAutomationTemplates", {}));
    for (const id of ["healthcheck.recheck-after-maintenance-or-incident", "catalog.record-last-incident-on-systems"]) {
      expectThat(templates.includes(id), `${id} is missing`);
    }
  });
  start("a config above a newer limit can be edited without touching it", async () => {
    const configuration = record.parse(await call("healthcheck/v1/getConfiguration", { id: ids.httpCheck }));
    const config = record.parse(configuration.config);
    expectThat(config.timeout === 700_000, `the timeout is ${text(config.timeout)}`);
    await call("healthcheck/v1/updateConfiguration", {
      id: ids.httpCheck,
      body: { name: "Checkout HTTP (edited)", config, collectors: configuration.collectors },
    });
    await call("healthcheck/v1/updateConfiguration", { id: ids.httpCheck, body: { name: "Checkout HTTP" } });
  }, [healthy, problemsNamed]);
  start("history from before the upgrade is kept", async () => {
    const history = z
      .object({ runs: z.array(record), total: z.number() })
      .loose()
      .parse(await call("healthcheck/v1/getDetailedHistory", { systemId: ids.database, configurationId: ids.flakyCheck, limit: 5, sortOrder: "asc" }));
    expectThat(Date.parse(String(history.runs[0]?.timestamp)) < upgradedAt, "no run from before the upgrade");
  });
  start("thresholds and retention are converted", async () => {
    const associations = z
      .array(z.object({ configurationId: z.string(), recoverySeconds: z.number().nullish() }).loose())
      .parse(await call("healthcheck/v1/getSystemAssociations", { systemId: ids.checkout }));
    const http = associations.find((row) => row.configurationId === ids.httpCheck);
    expectThat(http?.recoverySeconds === 60, `3 good runs at 30 s became ${text(http?.recoverySeconds)}`);
    expectThat(text(http).includes('"dailyRetentionDays":400'), text(http));
  });
  start("a script check still reads its secret", async () => {
    await eventually({
      what: "a healthy script run",
      timeoutMs: 120_000,
      check: async () => {
        const history = text(
          await call("healthcheck/v1/getDetailedHistory", { systemId: ids.checkout, configurationId: ids.scriptCheck, limit: 3, sortOrder: "desc" }),
        );
        return history.includes('"healthy"') && history.includes('"value":7');
      },
    });
  });
  start("anomaly sensitivity became a level and the mute is kept", async () => {
    const config = text(
      await call("anomaly/v1/getAnomalyAssignmentConfig", { systemId: ids.checkout, configurationId: ids.httpCheck }),
    );
    expectThat(config.includes("very-low"), config);
    const mutes = text(await call("anomaly/v1/listAnomalyNotificationMutes", { systemId: ids.checkout }));
    expectThat(mutes.includes("latencyMs"), mutes);
  });
  start("the SLO is kept", async () => {
    const slo = text(await call("slo/v1/getObjective", { id: ids.slo }));
    expectThat(slo.includes("99.9"), slo);
  });

  // --- Notifications -----------------------------------------------------------------
  const follows = start("every subscription became a follow", async () => {
    const follows = z
      .array(z.object({ resourceKey: z.string(), alertTypeIds: z.array(z.string()).nullable() }).loose())
      .parse(await call("notification/v1/listMyFollows"));
    const total = follows.reduce((sum, follow) => sum + (follow.alertTypeIds?.length ?? 0), 0);
    expectThat(total === Number(ids.subscriptions), `${ids.subscriptions} subscriptions became ${total}: ${text(follows)}`);
  });
  const message = start("a message still reaches the person's old channel", async () => {
    const before = upstream.webhooks.length;
    const incident = z.object({ id: z.string() }).loose().parse(
      await call("incident/v1/createIncident", { title: "After the upgrade", severity: "major", systemIds: [ids.checkout] }),
    );
    await eventually({
      what: "the notification webhook",
      check: async () =>
        upstream.webhooks.slice(before).some((hook) => hook.path === seeded.webhookPath && hook.body.includes("After the upgrade")),
    });
    await eventually({
      what: "the automation's webhook step",
      check: async () =>
        upstream.webhooks.slice(before).some((hook) => hook.path === "/hook/automation" && hook.body.includes("incident.created")),
    });
    await call("incident/v1/resolveIncident", { id: incident.id });
  }, [follows]);
  start("channel settings are kept", async () => {
    const strategies = rows.parse(await call("notification/v1/getDeliveryStrategies"));
    const of = (id: string) => strategies.find((strategy) => strategy.qualifiedId === id);
    const smtp = of("notification-smtp.smtp");
    expectThat(smtp?.enabled === true && text(smtp).includes("smtp.example.invalid"), text(smtp?.config));
    expectThat(text(smtp.storedSecretFields).includes("password"), text(smtp.storedSecretFields));
    expectThat(of("notification-backstage.backstage")?.enabled === true, "Backstage is off");
  });

  // --- Automations -----------------------------------------------------------------------
  start("automations are converted and run", async () => {
    const list = text(await call("automation/v1/listAutomations", {}));
    for (const name of ["Incident webhook", "Slow checkout", "Every minute", "Git automation"]) {
      expectThat(list.includes(name), `${name} is missing`);
    }
    const definition = text(await call("automation/v1/getAutomation", { id: ids.automation }));
    expectThat(!definition.includes("trigger.eventId"), "the removed alias is still in the definition");
    const numeric = text(await call("automation/v1/getAutomation", { id: ids.numericAutomation }));
    expectThat(numeric.includes("healthcheck.numeric_state"), numeric);
    await eventually({
      what: "a time-triggered run after the upgrade",
      timeoutMs: 90_000,
      check: async () => {
        const runs = z
          .object({ items: z.array(z.object({ startedAt: z.string(), status: z.string() }).loose()) })
          .loose()
          .parse(await call("automation/v1/listRuns", { automationId: ids.cronAutomation, limit: 5 }));
        return runs.items.some((run) => run.status === "success" && Date.parse(run.startedAt) > upgradedAt);
      },
    });
    expectThat(text(await call("automation/v1/listMigrationFailures")).includes('"items":[]'), "a migration failed");
  });
  start("a script that returns externalId still reports its reference", async () => {
    await eventually({
      what: "a successful run of Incident webhook with its ticket",
      check: async () => {
        const runs = z
          .object({ items: z.array(z.object({ id: z.string(), status: z.string(), startedAt: z.string() }).loose()) })
          .loose()
          .parse(await call("automation/v1/listRuns", { automationId: ids.automation, limit: 5 }));
        const run = runs.items.find((item) => Date.parse(item.startedAt) > upgradedAt && item.status === "success");
        if (!run) return false;
        const artifacts = z
          .object({ items: z.array(z.object({ runId: z.string(), data: z.unknown() }).loose()) })
          .loose()
          .parse(await call("automation/v1/listArtifacts", { automationId: ids.automation, state: "any", limit: 50 }));
        const own = artifacts.items.filter((artifact) => artifact.runId === run.id);
        return text(own).includes('"externalId":"TICKET-7"');
      },
    });
  }, [message]);

  // --- Incidents, maintenances, announcements --------------------------------------------
  start("incidents, maintenances and announcements are kept", async () => {
    const incident = text(await call("incident/v1/getIncident", { id: ids.incident }));
    expectThat(incident.includes("Root cause found") && incident.includes("https://example.com/t/1"), incident);
    const maintenance = text(await call("maintenance/v1/getMaintenance", { id: ids.maintenance }));
    expectThat(maintenance.includes("Announced"), maintenance);
    const announcements = text(await call("announcement/v1/listAllAnnouncements", {}));
    expectThat(announcements.includes("Hello **team**"), announcements);
  });

  // --- Telemetry --------------------------------------------------------------------------
  start("shippers push with their old tokens to the old addresses", async () => {
    const marker = `after-${crypto.randomUUID()}`;
    await pushTelemetry({ baseUrl, seeded, marker });
    await eventually({
      what: "the pushed log line",
      check: async () => text(await call("logstream/v1/searchEvents", { streamId: ids.logStream, text: marker })).includes(marker),
    });
  });
  start("the scrape source keeps running", async () => {
    await eventually({
      what: "a successful scrape",
      timeoutMs: 120_000,
      check: async () => {
        const source = record.parse(await call("telemetry/v1/getSource", { id: ids.scrape }));
        return source.lastError === null && Date.parse(String(source.lastRunAt)) > upgradedAt;
      },
    });
  });

  // --- Dashboards and status pages ---------------------------------------------------------
  start("dashboards, their widgets and the home dashboards are kept", async () => {
    const dashboard = text(await call("dashboards/v1/getDashboard", { id: ids.dashboard }));
    expectThat(dashboard.includes("healthcheck.metrics") && dashboard.includes("dashboards.text"), dashboard);
    const pins = text(await call("dashboards/v1/getHomePins"));
    expectThat(pins.includes(ids.dashboard ?? "-") && pins.includes(ids.homeDashboard ?? "-"), pins);
    const home = text(await call("dashboards/v1/getDashboard", { id: ids.homeDashboard }));
    expectThat(home.includes("viewer"), `the role "users" was not rewritten: ${home.slice(0, 400)}`);
  });
  start("the published status page still answers visitors, with every block", async () => {
    const page = z
      .object({ blocks: z.array(z.object({ id: z.string(), data: z.unknown() }).loose()) })
      .loose()
      .parse(await anonymous.call({ path: "statuspage/getPublishedStatusPage", input: { slug: "acme" } }));
    expectThat(page.blocks.length === 11, `${page.blocks.length} of 11 blocks`);
    const block = (id: string) => text(page.blocks.find((entry) => entry.id === id)?.data);
    expectThat(block("s").includes("Orders database"), `system health: ${block("s")}`);
    // Block "s" calls the system "Checkout". Since 1.0 that name counts for the whole page.
    expectThat(block("g").includes('"label":"Checkout"'), `group status: ${block("g")}`);
    expectThat(!text(page).includes("Checkout API"), `the internal name is public: ${text(page).slice(0, 900)}`);
    expectThat(block("i").includes("Checkout errors"), `incidents: ${block("i")}`);
    expectThat(block("m").includes("Database upgrade"), `maintenance: ${block("m")}`);
    const subscribers = text(await call("statuspage/v1/listStatusPageSubscribers", { statusPageId: ids.statusPage }));
    expectThat(subscribers.includes("customer@example.com"), subscribers);
  }, [message]);

  // --- Integrations, AI, packages, GitOps -----------------------------------------------------
  start("integration connections keep their secrets", async () => {
    const jira = text(await call("integration/v1/getConnection", { id: ids.jira }));
    expectThat(jira.includes("bot@example.com") && jira.includes("apiToken"), jira);
    expectThat(text(await call("ai/v1/listSkills")).includes("How to triage"), "the AI skill is lost");
  });
  start("installed script packages are ready without downloading them again", async () => {
    await eventually({
      what: "the package install state",
      timeoutMs: 120_000,
      check: async () => record.parse(await call("script-packages/v1/getInstallState")).status === "ready",
    });
  });
  start("the Git repository written for the old release keeps syncing", async () => {
    await call("gitops/v1/triggerSync", { providerId: ids.gitProvider });
    await eventually({
      what: "a sync without errors",
      timeoutMs: 120_000,
      check: async () => {
        const provenance = z
          .object({ items: z.array(z.object({ entityName: z.string(), status: z.string(), errorMessage: z.string().nullable() }).loose()) })
          .loose()
          .parse(await call("gitops/v1/listProvenance", { limit: 100 }));
        const failed = provenance.items.find((row) => row.status !== "synced");
        if (failed) throw new Error(text(failed));
        const provider = z.array(record).parse(await call("gitops/v1/listProviders"))[0];
        return provenance.items.length >= 8 && Date.parse(String(provider?.lastSyncAt)) > upgradedAt;
      },
    });
  });

  // --- Old clients ---------------------------------------------------------------------------------
  start("a pipeline written for 0.x keeps working with its old key", async () => {
    const pipeline = createClient({ baseUrl, headers: seeded.applicationHeaders });
    const systems = text(await pipeline.call({ path: "catalog/getSystems", input: {} }));
    expectThat(systems.includes("Checkout API"), systems.slice(0, 300));
    const incidents = z
      .object({ incidents: z.array(record) })
      .loose()
      .parse(await pipeline.call({ path: "incident/listIncidents", input: { includeResolved: true } }));
    expectThat(incidents.incidents.length >= 3, `${incidents.incidents.length} incidents`);
    await pipeline.call({ path: "integration/getConnection", input: { connectionId: ids.jira } });
    const provenance = await pipeline.call({ path: "gitops/listProvenance", input: {} });
    expectThat(Array.isArray(provenance), "listProvenance is no list");
    await pipeline.call({
      path: "healthcheck/getConfigurationAssignments",
      input: { configId: ids.httpCheck },
    });
    const rest = await fetch(`${baseUrl}/rest/catalog/getSystems`, { headers: seeded.applicationHeaders });
    const restBody = await rest.text();
    expectThat(rest.ok && restBody.includes("Checkout API"), `REST answered ${rest.status}`);
    const gone = await pipeline.call({ path: "catalog/createView", input: { name: "x", configuration: {} } }).catch(String);
    expectThat(String(gone).includes("410") && String(gone).includes("saved catalog views"), String(gone));
  }, [message]);
  start("a person subscribes and unsubscribes with the old calls", async () => {
    // A system the admin did not follow before.
    const { systems } = z
      .object({ systems: z.array(z.object({ id: z.string(), name: z.string() }).loose()) })
      .loose()
      .parse(await call("catalog/getSystems", {}));
    const groupId = `incident.system.${systems.find((system) => system.name === "Git ledger")?.id}`;
    await call("notification/subscribe", { groupId });
    const status = record.parse(await call("notification/getMySubscriptionStatus", { groupIds: [groupId] }));
    expectThat(status[groupId] === true, text(status));
    await call("notification/unsubscribe", { groupId });
  }, [message]);

  // --- What the admin is told -------------------------------------------------------------------------
  start("the admin sees what changed, and nobody else does", async () => {
    const summary = z
      .object({ upgrade: record.nullable(), entries: z.array(z.object({ id: z.string() }).loose()) })
      .parse(await call("updates/v1/getUpgradeSummary"));
    const entries = summary.entries.map((entry) => entry.id);
    for (const id of [
      "auth.guests-see-nothing",
      "auth.sign-ins-need-approval",
      "auth.merged-role-permissions",
      "healthcheck.rules-keep-old-comparison",
    ]) {
      expectThat(entries.includes(id), `${id} is missing: ${entries.join(" ")}`);
    }
    const member = await signedIn(MEMBER);
    const denied = await member.call({ path: "updates/v1/getUpgradeSummary" }).then(() => false).catch(() => true);
    expectThat(denied, "a member can read the upgrade summary");
  });
  start("a run that was waiting during the upgrade goes on, once", async () => {
    await eventually({
      what: "the step after the delay",
      timeoutMs: 240_000,
      check: async () => upstream.webhooks.some((hook) => hook.path === WAITED_HOOK),
    });
    // The step's webhook arrives a moment before the run is recorded as done.
    await eventually({
      what: "the run finishing",
      check: async () => {
        const runs = text(await call("automation/v1/listRuns", { automationId: ids.waitingAutomation, limit: 5 }));
        expectThat(runs.includes('"status":"success"'), runs.slice(0, 900));
        return true;
      },
    });
    const times = upstream.webhooks.filter((hook) => hook.path === WAITED_HOOK).length;
    expectThat(times === 1, `it ran ${times} times`);
  }, rest());
  await done();
}
