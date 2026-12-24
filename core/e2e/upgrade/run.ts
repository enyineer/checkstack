/**
 * The upgrade test: starts a REAL released image, fills it through its own API,
 * then starts the image under test on the same database and asserts that
 * everything is there and works, with nobody having done anything.
 *
 *   bun core/e2e/upgrade/run.ts --to checkstack:local
 *
 * Paths (each but candidate-fresh starts from the same data written by 0.149.0):
 *   direct     a boot killed halfway, then two pods starting at once, the full
 *              verification, a browser pass, and a restart that changes nothing
 *   rolling    an old and a new pod serving side by side, then the old one stops
 *   candidate  0.149.0 -> the last release candidate, filled with everything the
 *              candidates introduced -> the image under test
 *   candidate-fresh
 *              the same, for an instance that started on the candidate
 *   new-satellite
 *              the new satellite against the REAL old core, then the core upgrades
 *   history    a large run history and log volume, timed
 *
 * Every old release also leaves BullMQ jobs in Redis (waiting, delayed,
 * repeating, failed, finished; some weeks old, see queue-leftovers.ts), and two
 * plugins installed at runtime, one with the id of a plugin that is built in
 * since 1.0 (installed-plugins.ts).
 *
 * Options:
 *   --to <image>            image under test (required)
 *   --from <image>          default ghcr.io/enyineer/checkstack:0.149.0
 *   --from-satellite <img>  default ghcr.io/enyineer/checkstack-satellite:0.149.0
 *   --candidate <image>     default ghcr.io/enyineer/checkstack:1.0.0-rc.18
 *   --satellite <image>     satellite under test (required by new-satellite)
 *   --to-browser <image>    browser image under test (required by candidate-fresh,
 *                           so the browser check of the candidate really runs)
 *   --candidate-browser <i> default ghcr.io/enyineer/checkstack-browser:1.0.0-rc.18
 *   --paths direct,rolling  run a subset
 *   --history-rows <n>      health check runs of the history path (default 500000)
 *   --no-browser            skip the browser pass
 *   --logs <dir>            write the logs of every container there
 *
 * Needs Docker; removes every container and volume it creates. Runs in the
 * release preflight, so no image ships without it (release-preflight.yml).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { createClient, signIn } from "./client";
import { browserPass, candidatePass } from "./browser";
import { ADMIN, LDAP_CA, MEMBER, seedOld, type Seeded } from "./seed-0.149";
import { seedCandidate, type CandidateSeeded, type Read } from "./seed-candidate";
import { docker, startStack, type Pod, type Stack } from "./stack";
import { withNextVersion } from "./stamp";
import { startUpstream, type Upstream } from "./upstream";
import { createChecks, eventually, expectThat, pushTelemetry, verifyUpgraded, type Checks } from "./verify";
import { verifyCandidate } from "./verify-candidate";
import { verifyPlugins } from "./verify-plugins";
import { CLASHING, installPlugin, NOTES, NOTES_RENAMED, PLUGIN_CONFIG, pluginState } from "./installed-plugins";
import { leaveOldJobs, QUEUE_PREFIX, runsPerMinute, seedRedisQueue, verifyLeftovers, type QueueSeed } from "./queue-leftovers";

const PATHS = ["direct", "rolling", "candidate", "candidate-fresh", "new-satellite", "history"] as const;
type PathName = (typeof PATHS)[number];

const { values: options } = parseArgs({
  options: {
    to: { type: "string" },
    from: { type: "string", default: "ghcr.io/enyineer/checkstack:0.149.0" },
    "from-satellite": { type: "string", default: "ghcr.io/enyineer/checkstack-satellite:0.149.0" },
    candidate: { type: "string", default: "ghcr.io/enyineer/checkstack:1.0.0-rc.18" },
    satellite: { type: "string" },
    "to-browser": { type: "string" },
    "candidate-browser": { type: "string", default: "ghcr.io/enyineer/checkstack-browser:1.0.0-rc.18" },
    paths: { type: "string", default: PATHS.join(",") },
    "history-rows": { type: "string", default: "500000" },
    "no-browser": { type: "boolean", default: false },
    logs: { type: "string" },
  },
});
if (!options.to) {
  throw new Error("Usage: bun core/e2e/upgrade/run.ts --to <image> (see the header of this file)");
}
const paths = z.array(z.enum(PATHS)).parse(options.paths.split(","));
/** A path that cannot run fails the test instead of being skipped. */
const requiredBy = ({ value, option, path }: { value: string | undefined; option: string; path: PathName }): string => {
  if (value === undefined && paths.includes(path)) throw new Error(`The path ${path} needs ${option} <image>`);
  return value ?? "";
};
const newSatellite = requiredBy({ value: options.satellite, option: "--satellite", path: "new-satellite" });
const browserImage = requiredBy({ value: options["to-browser"], option: "--to-browser", path: "candidate-fresh" });

const timings: { what: string; ms: number }[] = [];
const timed = ({ what, ms }: { what: string; ms: number }): void => {
  timings.push({ what, ms });
  console.log(`   ${what}: ${(ms / 1000).toFixed(1)} s`);
};
const step = (message: string): void => console.log(`\n== ${message}`);

/** Log lines of the new release that mean an upgrade step went wrong. */
const UPGRADE_FAILURE = /deadlock|migration.*fail|fail.*migrat|already exists|does not exist|save the (config|check|source) to fix|backfill failed|failed to persist|reconcile failed|packages not ready|permission denied|gave up after/i;

async function assertCleanLogs({ checks, pod, what }: { checks: Checks; pod: Pod; what: string }): Promise<void> {
  await checks.check(`${what}: the log reports no failed upgrade step`, async () => {
    const log = await pod.logs();
    const lines = log
      .split("\n")
      .filter((line) => /"level":"(warn|error)"/.test(line) && UPGRADE_FAILURE.test(line));
    expectThat(lines.length === 0, lines.slice(0, 5).map((line) => line.slice(0, 400)).join("\n"));
  });
}

async function keepLogs({ pod }: { pod: Pod }): Promise<void> {
  if (!options.logs) return;
  mkdirSync(options.logs, { recursive: true });
  writeFileSync(path.join(options.logs, `${pod.name}.log`), await pod.logs());
}

const quoted = (table: string): string =>
  table.split(/\.(?=[^.]+$)/).map((part) => `"${part}"`).join(".");

/**
 * The configuration an instance holds, as one hash per table. Tables that grow
 * by running (runs, logs, jobs, sessions) are left out: a restart must not
 * change anything a person configured.
 */
async function configurationState({ stack }: { stack: Stack }): Promise<Map<string, string>> {
  const RUNTIME = /run|bucket|aggregates|dispatch|event|hourly|activity|attempt|transition|artifact|dwell|wake|wait|lock|session|rate_limit|jwks|jwt|notification(s|_thread|_digest)|provenance|state|snapshot|baseline|anomal|streak|series|names|pattern|span|summar|problem|outbox|heartbeat|satellites|liveness|verification|usage|cache|sync|status$|counter|telemetry_sources|providers|plugins$|plugin_configs|follow_migrations|stream|recent|page/i;
  const listed = await stack.sql({
    text: "select schemaname || '.' || relname from pg_stat_user_tables where schemaname like 'plugin_%' order by 1",
  });
  const tables = listed.split("\n");
  const configured = tables.filter((table) => !RUNTIME.test(table.split(".").at(-1) ?? ""));
  const hashes = await stack.sql({
    text: configured
      .map(
        (table) =>
          `select '${table}|' || count(*) || ':' || coalesce(md5(string_agg(row, '' order by row)), '') from (select (to_jsonb(t) - 'updated_at' - 'last_seen_at' - 'upserted_at')::text as row from ${quoted(table)} t) rows`,
      )
      .join(" union all "),
  });
  return new Map(
    hashes.split("\n").map((line) => {
      const [table = "", hash = ""] = line.split("|");
      return [table, hash];
    }),
  );
}

interface Scenario {
  stack: Stack;
  upstream: Upstream;
  seeded: Seeded;
  port: number;
  checks: Checks;
  /** The old release with the plugins that were installed on it. */
  oldImage: string;
}

/** Points the seed's credentials at the address the pod answers on. */
const urlOf = (port: number): string => `http://localhost:${port}`;

async function startSatellite({
  image,
  stack,
  seeded,
  port,
  label,
}: Pick<Scenario, "stack" | "seeded" | "port"> & { image: string; label: string }): Promise<Pod> {
  return stack.startSatellite({
    image,
    label,
    coreUrl: urlOf(port),
    clientId: seeded.satellite.clientId,
    token: seeded.satellite.token,
    env: { CHECKSTACK_SATELLITE_LOG_RECEIVERS: "true", CHECKSTACK_SATELLITE_TELEMETRY: "true" },
  });
}

const startOldSatellite = (args: Pick<Scenario, "stack" | "seeded" | "port"> & { label: string }): Promise<Pod> =>
  startSatellite({ ...args, image: options["from-satellite"] });

/** A log line sent through a satellite's local receiver reaches its stream. */
async function satelliteForwards({
  satellite,
  seeded,
  baseUrl,
  search = "logstream/v1/searchEvents",
}: {
  satellite: Pod;
  seeded: Seeded;
  baseUrl: string;
  /** The search procedure, at the address the core under it has. */
  search?: string;
}): Promise<void> {
  const marker = `edge-${crypto.randomUUID()}`;
  const script = `const r = await fetch("http://127.0.0.1:4318/v1/logs", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer ${seeded.logPush.token}" }, body: JSON.stringify({ resourceLogs: [{ resource: { attributes: [] }, scopeLogs: [{ logRecords: [{ timeUnixNano: String(Date.now()) + "000000", severityNumber: 9, body: { stringValue: "${marker}" } }] }] }] }) }); if (!r.ok) throw new Error(r.status + " " + await r.text());`;
  await docker({ args: ["exec", satellite.name, "bun", "-e", script] });
  const admin = createClient({ baseUrl, headers: seeded.adminHeaders });
  await eventually({
    what: "the log line of the satellite",
    check: async () =>
      JSON.stringify(
        await admin.call({ path: search, input: { streamId: seeded.ids.logStream, text: marker } }),
      ).includes(marker),
  });
}

async function runDirect({ stack, upstream, seeded, port, checks }: Scenario): Promise<void> {
  step("direct: a boot that dies halfway");
  const interrupted = await stack.startPod({ image: target, label: "direct-interrupted", port });
  // Kill it in the middle of the plugin migrations: some have run, most have not.
  await eventually({
    what: "the first plugin migrations",
    check: async () =>
      (await stack.sql({ text: "select to_regclass('\"plugin_problems\".problems') is not null or to_regclass('\"plugin_oncall\".schedules') is not null" })) === "t",
  });
  await interrupted.kill();
  await keepLogs({ pod: interrupted });
  await interrupted.remove();

  step("direct: two new pods start at once");
  const first = await stack.startPod({ image: target, label: "direct-a", port });
  const second = await stack.startPod({ image: target, label: "direct-b" });
  const [ready] = await Promise.all([first.ready(), second.ready()]);
  timed({ what: "0.149.0 -> new, two pods, until ready", ms: ready });

  const satellite = await startOldSatellite({ stack, seeded, port, label: "direct-sat" });
  await verifyUpgraded({ checks, baseUrl: first.baseUrl, seeded, upstream });
  await checks.check("an old satellite keeps forwarding telemetry to the new core", () =>
    satelliteForwards({ satellite, seeded, baseUrl: first.baseUrl }),
  );
  await checks.check("the second pod gives the same answers", async () => {
    const [one, other] = await Promise.all(
      [first, second].map(({ baseUrl }) =>
        createClient({ baseUrl, headers: seeded.adminHeaders }).call({ path: "auth/v1/getRoles" }),
      ),
    );
    expectThat(JSON.stringify(one) === JSON.stringify(other), "the pods disagree about the roles");
  });
  await verifyLeftovers({
    checks, baseUrl: first.baseUrl, adminHeaders: seeded.adminHeaders, stack, upstream, queue: seeded.queue,
  });
  await checks.check("two pods run a check of a 10 second interval as often as one", async () => {
    const runs = await runsPerMinute({ stack, configurationId: seeded.ids.flakyCheck ?? "" });
    expectThat(runs >= 4 && runs <= 8, `${runs} runs in a minute`);
  });
  await verifyPlugins({
    checks, baseUrl: first.baseUrl, otherPods: [second.baseUrl], adminHeaders: seeded.adminHeaders, stack, installedOn: "0.x",
  });
  await assertCleanLogs({ checks, pod: first, what: "first pod" });
  await assertCleanLogs({ checks, pod: second, what: "second pod" });

  if (!options["no-browser"]) {
    step("direct: browser pass");
    await browserPass({ checks, baseUrl: first.baseUrl, seeded, shotsDir: options.logs });
  }

  step("direct: a restart changes nothing");
  await second.stop();
  await first.stop();
  const before = await configurationState({ stack });
  const restarted = await stack.startPod({ image: target, label: "direct-restart" });
  timed({ what: "plain restart, until ready", ms: await restarted.ready() });
  await Bun.sleep(10_000);
  await restarted.stop();
  await checks.check("a second start changes no configuration", async () => {
    const after = await configurationState({ stack });
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter((table) => before.get(table) !== after.get(table));
    expectThat(before.size > 40, `only ${before.size} tables compared`);
    expectThat(changed.length === 0, `changed: ${changed.join(", ")}`);
  });
  await assertCleanLogs({ checks, pod: restarted, what: "restart" });
  for (const pod of [first, second, restarted, satellite]) {
    await keepLogs({ pod });
    await pod.remove();
  }
}

async function runRolling({ stack, upstream, seeded, port, checks, oldImage }: Scenario): Promise<void> {
  step("rolling: one old and one new pod");
  const oldPod = await stack.startPod({ image: oldImage, label: "rolling-old", port });
  await oldPod.ready();
  const newPod = await stack.startPod({ image: target, label: "rolling-new" });
  timed({ what: "new pod next to a running old pod, until ready", ms: await newPod.ready() });

  const oldAdmin = createClient({ baseUrl: oldPod.baseUrl, headers: seeded.adminHeaders });
  const newAdmin = createClient({ baseUrl: newPod.baseUrl, headers: seeded.adminHeaders });
  await checks.check("the new pod leaves configs as they are, so the old one can read them", async () => {
    // It encrypts what 0.x stored in the clear only after ten minutes.
    await newAdmin.call({ path: "auth/v1/getStrategies" });
    const stored = await stack.sql({ text: "select data::text from plugin_configs where plugin_id in ('auth-ldap', 'auth') and config_id like '%ldap%'" });
    expectThat(stored.includes(LDAP_CA), "the certificate of LDAP was rewritten");
    const strategies = JSON.stringify(await oldAdmin.call({ path: "auth/getStrategies" }));
    expectThat(strategies.includes("cn=admin,dc=example,dc=com"), strategies.slice(0, 400));
  });
  await checks.check("an installed plugin keeps working on the old pod", async () => {
    const state = await pluginState({ client: oldAdmin, pluginId: NOTES.pluginId });
    expectThat(state.notes.length === 1 && Bun.deepEquals(state.config, PLUGIN_CONFIG), JSON.stringify(state));
  });
  await verifyLeftovers({
    checks, baseUrl: newPod.baseUrl, adminHeaders: seeded.adminHeaders, stack, upstream, queue: seeded.queue, oldPodRuns: true,
  });
  // From here on both use the same queue in Redis.
  await oldAdmin.call({
    path: "queue/updateConfiguration",
    input: { pluginId: "bullmq", config: { host: "host.docker.internal", port: stack.redisPort, keyPrefix: QUEUE_PREFIX, concurrency: 10 } },
  });
  await checks.check("the old pod keeps serving while the new one runs", async () => {
    const systems = JSON.stringify(await oldAdmin.call({ path: "catalog/getSystems", input: {} }));
    expectThat(systems.includes("Checkout API"), systems.slice(0, 300));
    const response = await fetch(`${oldPod.baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: oldPod.baseUrl },
      body: JSON.stringify({ email: MEMBER.email, password: MEMBER.password }),
    });
    expectThat(response.ok, `signing in on the old pod: ${response.status}`);
    await pushTelemetry({ baseUrl: oldPod.baseUrl, seeded, marker: "rolling" });
  });
  await checks.check("messages go out while both versions run", async () => {
    // Either pod may pick up the work, so several events cover both.
    const before = upstream.webhooks.length;
    const incidents: string[] = [];
    for (const [index, client] of [oldAdmin, newAdmin, oldAdmin, newAdmin].entries()) {
      const versioned = client === newAdmin ? "v1/" : "";
      const incident = z.object({ id: z.string() }).loose().parse(
        await client.call({
          path: `incident/${versioned}createIncident`,
          input: { title: `Rolling ${index}`, severity: "major", systemIds: [seeded.ids.checkout] },
        }),
      );
      incidents.push(incident.id);
    }
    await eventually({
      what: "a message about each of the four incidents",
      timeoutMs: 120_000,
      check: async () => {
        const bodies = upstream.webhooks.slice(before).filter((hook) => hook.path === seeded.webhookPath).map((hook) => hook.body);
        const missing = [0, 1, 2, 3].filter((index) => !bodies.some((body) => body.includes(`Rolling ${index}`)));
        if (missing.length > 0) throw new Error(`no message about ${missing.map((index) => `Rolling ${index}`).join(", ")}`);
        return true;
      },
    });
    await Bun.sleep(5000);
    // 0.x could lose an event to another receiver. Nothing may happen twice.
    const twice = [0, 1, 2, 3].filter(
      (index) => upstream.webhooks.filter((hook) => hook.path === seeded.queue.hookPath && hook.body.includes(incidents[index] ?? "")).length > 1,
    );
    expectThat(twice.length === 0, `the automation ran twice for ${twice.map((index) => `Rolling ${index}`).join(", ")}`);
    for (const id of incidents) await newAdmin.call({ path: "incident/v1/resolveIncident", input: { id } });
  });
  await checks.check("what one pod writes, the other reads", async () => {
    const created = z.object({ id: z.string() }).loose().parse(
      await oldAdmin.call({
        path: "incident/createIncident",
        input: { title: "Written by the old pod", severity: "major", systemIds: [seeded.ids.database] },
      }),
    );
    const read = JSON.stringify(await newAdmin.call({ path: "incident/v1/getIncident", input: { id: created.id } }));
    expectThat(read.includes("Written by the old pod"), read);
    const system = z.object({ id: z.string() }).loose().parse(
      await newAdmin.call({ path: "catalog/v1/createSystem", input: { name: "Written by the new pod" } }),
    );
    const seen = JSON.stringify(await oldAdmin.call({ path: "catalog/getSystems", input: {} }));
    expectThat(seen.includes(system.id), "the old pod does not see the new system");
    await newAdmin.call({ path: "incident/v1/resolveIncident", input: { id: created.id } });
  });
  await checks.check("somebody who registers through the old pod can use the new one", async () => {
    const person = { name: "Rolf Rolling", email: "rolf@example.com", password: "Upgrade-Test-4!" };
    await oldAdmin.call({ path: "auth/createCredentialUser", input: person });
    const rolf = await signIn({ baseUrl: newPod.baseUrl, email: person.email, password: person.password });
    const systems = JSON.stringify(await rolf.call({ path: "catalog/v1/listSystems", input: {} }));
    expectThat(systems.includes("Checkout API"), "the person sees nothing on the new pod");
  });

  await checks.check("a plugin gets its 1.0 version and a new id while an old pod still runs", async () => {
    await installPlugin({ admin: newAdmin, plugin: NOTES_RENAMED });
    const state = await pluginState({ client: newAdmin, pluginId: NOTES_RENAMED.pluginId });
    expectThat(state.notes.length === 1 && Bun.deepEquals(state.config, PLUGIN_CONFIG), JSON.stringify(state));
    expectThat(await oldPod.isRunning(), "the old pod stopped");
    const systems = JSON.stringify(await oldAdmin.call({ path: "catalog/getSystems", input: {} }));
    expectThat(systems.includes("Checkout API"), systems.slice(0, 300));
  });

  step("rolling: the old pod stops");
  await oldPod.stop();
  const replacement = await stack.startPod({ image: target, label: "rolling-new2", port });
  await replacement.ready();
  const satellite = await startOldSatellite({ stack, seeded, port, label: "rolling-sat" });
  await verifyUpgraded({ checks, baseUrl: replacement.baseUrl, seeded, upstream });
  for (const pod of [newPod, replacement]) await assertCleanLogs({ checks, pod, what: "rolling" });
  for (const pod of [oldPod, newPod, replacement, satellite]) {
    await keepLogs({ pod });
    await pod.remove();
  }
}

/**
 * The candidates left the Users role of 0.x next to the new Viewer role; the
 * release replaces it, also where a dashboard names it. The only stored value
 * that reads differently on purpose.
 */
const withUsersReplacedByViewer = ({ reads }: { reads: Read[] }): Read[] =>
  reads.map((read) => {
    if (read.path === "auth/v1/getRoles") {
      return { ...read, value: z.array(z.object({ id: z.string() }).loose()).parse(read.value).filter(({ id }) => id !== "users") };
    }
    if (read.path.startsWith("dashboards/")) {
      return { ...read, value: JSON.parse(JSON.stringify(read.value).replaceAll('"users"', '"viewer"')) as unknown };
    }
    return read;
  });

/** Fills a running candidate, stops it and starts the image under test in its place. */
async function upgradeCandidate({
  stack,
  upstream,
  candidate,
  admin,
  port,
  checks,
  label,
  image,
  candidateImage,
  browser,
}: Pick<Scenario, "stack" | "upstream" | "port" | "checks"> & {
  candidate: Pod;
  admin: ReturnType<typeof createClient>;
  label: string;
  image: string;
  candidateImage: string;
  browser: boolean;
}): Promise<{ pod: Pod; seeded: CandidateSeeded }> {
  let seeded: CandidateSeeded;
  let queue: QueueSeed;
  try {
    seeded = await seedCandidate({ pod: candidate, upstream, admin });
    queue = await seedRedisQueue({
      pod: candidate, admin, stack, image: candidateImage, upstream, versioned: true,
      runAs: seeded.ids.application ?? "", systemId: seeded.ids.billing ?? "",
    });
    // Last: with the id of a built-in plugin the candidate runs until its next start.
    for (const plugin of [NOTES, CLASHING]) {
      await installPlugin({ admin, plugin: { ...plugin, api: "rc" } });
      await pluginState({ client: admin, pluginId: plugin.pluginId, add: `from-${plugin.pluginId}` });
      await pluginState({ client: admin, pluginId: plugin.pluginId, config: PLUGIN_CONFIG });
    }
  } finally {
    await keepLogs({ pod: candidate });
  }
  await candidate.stop();
  await keepLogs({ pod: candidate });
  await candidate.remove();
  await leaveOldJobs({ stack, image: candidateImage, seed: queue, positional: false });

  const since = upstream.webhooks.length;

  step(`${label}: -> new`);
  const pod = await stack.startPod({ image, label: `${label}-new`, port, browser });
  timed({ what: `${label}: release candidate -> new, until ready`, ms: await pod.ready() });
  await verifyCandidate({
    checks,
    baseUrl: pod.baseUrl,
    seeded: { ...seeded, reads: withUsersReplacedByViewer({ reads: seeded.reads }) },
    upstream,
    browser,
  });
  await verifyLeftovers({
    checks, baseUrl: pod.baseUrl, adminHeaders: seeded.adminHeaders, stack, upstream, queue, since,
  });
  await verifyPlugins({ checks, baseUrl: pod.baseUrl, adminHeaders: seeded.adminHeaders, stack, installedOn: "rc" });
  if (!options["no-browser"]) {
    await candidatePass({ checks, baseUrl: pod.baseUrl, seeded, shotsDir: options.logs });
  }
  return { pod, seeded };
}

async function runCandidate({ stack, upstream, seeded, port, checks }: Scenario): Promise<void> {
  step(`candidate: 0.149.0 -> ${options.candidate}`);
  // The candidate does not start next to a plugin with the id of a built-in one,
  // so whoever came this far had uninstalled it. It installs its own below.
  await stack.sql({
    text: `drop schema if exists plugin_voice cascade; drop schema if exists "plugin_acme-notes" cascade;
      delete from plugin_configs where plugin_id in ('voice', 'acme-notes'); delete from plugins where name like '@acme/%'`,
  });
  // What 0.x left in Redis is for the direct path; the candidate leaves its own.
  await stack.redis({ command: ["FLUSHDB"] });
  const candidate = await stack.startPod({ image: options.candidate, label: "rc", port });
  await candidate.ready();
  // Let its boot work (follow conversion, role conversion, archive import) finish.
  await Bun.sleep(20_000);
  const { pod } = await upgradeCandidate({
    stack,
    upstream,
    candidate,
    admin: createClient({ baseUrl: candidate.baseUrl, headers: seeded.adminHeaders }),
    port,
    checks,
    label: "candidate",
    image: target,
    candidateImage: options.candidate,
    browser: false,
  });
  const satellite = await startOldSatellite({ stack, seeded, port, label: "rc-sat" });
  await verifyUpgraded({ checks, baseUrl: pod.baseUrl, seeded, upstream });
  await assertCleanLogs({ checks, pod, what: "after the candidate" });
  for (const container of [pod, satellite]) {
    await keepLogs({ pod: container });
    await container.remove();
  }
}

async function runFreshCandidate({ stack, upstream, port, checks }: Scenario): Promise<void> {
  step(`candidate-fresh: a new instance on ${options["candidate-browser"]}`);
  await stack.empty();
  const candidate = await stack.startPod({ image: options["candidate-browser"], label: "fresh", port, browser: true });
  timed({ what: "release candidate first start, until ready", ms: await candidate.ready() });
  await createClient({ baseUrl: candidate.baseUrl, headers: {} }).call({ path: "auth/v1/completeOnboarding", input: ADMIN });
  // Nobody saves this setting here, so an upgrade must keep what applied unsaved.
  const signUpOpen = async (baseUrl: string): Promise<boolean> =>
    z
      .object({ allowRegistration: z.boolean() })
      .loose()
      .parse(await createClient({ baseUrl, headers: {} }).call({ path: "auth/v1/getRegistrationStatus" })).allowRegistration;
  const signUpWasOpen = await signUpOpen(candidate.baseUrl);
  const { pod, seeded } = await upgradeCandidate({
    stack,
    upstream,
    candidate,
    admin: await signIn({ baseUrl: candidate.baseUrl, email: ADMIN.email, password: ADMIN.password }),
    port,
    checks,
    label: "candidate-fresh",
    image: browserTarget,
    candidateImage: options["candidate-browser"],
    browser: true,
  });
  await checks.check("whether people may sign up themselves is unchanged", async () => {
    const isOpen = await signUpOpen(pod.baseUrl);
    if (isOpen !== signUpWasOpen) throw new Error(`was ${signUpWasOpen}, is now ${isOpen}`);
  });
  await checks.check("the admin is not told that 0.x behavior changed here", async () => {
    const { entries } = z
      .object({ entries: z.array(z.object({ id: z.string(), kind: z.string() }).loose()) })
      .loose()
      .parse(await createClient({ baseUrl: pod.baseUrl, headers: seeded.adminHeaders }).call({ path: "updates/v1/getUpgradeSummary" }));
    const changed = entries.filter(({ kind }) => kind === "changed").map(({ id }) => id);
    if (changed.length > 0) throw new Error(`listed as changed: ${changed.join(" ")}`);
  });
  await assertCleanLogs({ checks, pod, what: "after the fresh candidate" });
  await keepLogs({ pod });
  await pod.remove();
}

/** Core and satellites are updated independently: the new satellite serves the real old core. */
async function runNewSatellite({ stack, seeded, port, checks, oldImage }: Scenario): Promise<void> {
  step(`new-satellite: ${newSatellite} against ${options.from}`);
  const oldCore = await stack.startPod({ image: oldImage, label: "old-core", port });
  await oldCore.ready();
  const startedAt = Date.now();
  const satellite = await startSatellite({ image: newSatellite, stack, seeded, port, label: "new-sat" });

  const runsOnSatellite = ({ baseUrl, version, since }: { baseUrl: string; version: string; since: number }): Promise<void> => {
    const admin = createClient({ baseUrl, headers: seeded.adminHeaders });
    return eventually({
      what: "a healthy run of Checkout HTTP on the satellite",
      timeoutMs: 120_000,
      check: async () => {
        const { runs } = z
          .object({ runs: z.array(z.object({ status: z.string(), timestamp: z.string(), sourceId: z.string().nullish() }).loose()) })
          .loose()
          .parse(
            await admin.call({
              path: `healthcheck/${version}getDetailedHistory`,
              input: { systemId: seeded.ids.checkout, configurationId: seeded.ids.httpCheck, limit: 50, sortOrder: "desc" },
            }),
          );
        const own = runs.filter((run) => run.sourceId === seeded.satellite.id && Date.parse(run.timestamp) > since);
        const bad = own.find((run) => run.status !== "healthy");
        if (bad) throw new Error(`a run turned ${bad.status}: ${JSON.stringify(bad).slice(0, 900)}`);
        return own.length > 0;
      },
    });
  };
  const online = async ({ baseUrl, version }: { baseUrl: string; version: string }): Promise<void> => {
    const admin = createClient({ baseUrl, headers: seeded.adminHeaders });
    await eventually({
      what: "the satellite being online",
      check: async () =>
        JSON.stringify(await admin.call({ path: `satellite/${version}listSatellites` })).includes('"status":"online"'),
    });
  };
  await checks.check("the old core shows the new satellite online", () => online({ baseUrl: oldCore.baseUrl, version: "" }));
  await checks.check("the new satellite runs the checks of the old core", () =>
    runsOnSatellite({ baseUrl: oldCore.baseUrl, version: "", since: startedAt }),
  );
  await checks.check("the new satellite forwards telemetry to the old core", () =>
    satelliteForwards({ satellite, seeded, baseUrl: oldCore.baseUrl, search: "logstream/searchEvents" }),
  );

  step("new-satellite: the core is upgraded under it");
  await oldCore.stop();
  const newCore = await stack.startPod({ image: target, label: "new-core", port });
  await newCore.ready();
  const upgradedAt = Date.now();
  await checks.check("the satellite comes back by itself after the core was upgraded", () => online({ baseUrl: newCore.baseUrl, version: "v1/" }));
  await checks.check("it runs the checks of the new core", () => runsOnSatellite({ baseUrl: newCore.baseUrl, version: "v1/", since: upgradedAt }));
  await checks.check("it forwards telemetry to the new core", () => satelliteForwards({ satellite, seeded, baseUrl: newCore.baseUrl }));
  await checks.check("the satellite reports no error it cannot recover from", async () => {
    expectThat(await satellite.isRunning(), "it stopped");
    const log = await satellite.logs();
    const lines = log.split("\n").filter((line) => /unknown message|invalid message|unsupported|TypeError|ZodError|permission denied|reconcile .*failed/i.test(line));
    expectThat(lines.length === 0, lines.slice(0, 5).join("\n"));
  });
  for (const pod of [oldCore, newCore, satellite]) {
    await keepLogs({ pod });
    await pod.remove();
  }
}

async function runHistory({ stack, seeded, port, checks }: Scenario): Promise<void> {
  const count = Number(options["history-rows"]);
  step(`history: ${count} health check runs and ${count} log lines`);
  await stack.sql({
    text: `insert into plugin_healthcheck.health_check_runs (id, configuration_id, system_id, status, result, latency_ms, source_label, timestamp)
      select gen_random_uuid(), '${seeded.ids.flakyCheck}', '${seeded.ids.database}',
        (case when i % 97 = 0 then 'unhealthy' else 'healthy' end)::plugin_healthcheck.health_check_status,
        jsonb_build_object('status', 'healthy', 'latencyMs', i % 400, 'metadata', jsonb_build_object('connected', true, 'collectors', jsonb_build_object('col-flaky', jsonb_build_object('statusCode', 200, 'statusText', 'OK', 'body', repeat('x', 300))))),
        i % 400, 'Local', now() - (i || ' seconds')::interval
      from generate_series(1, ${count}) i`,
  });
  const size = await stack.sql({ text: "select pg_size_pretty(pg_database_size('checkstack'))" });
  console.log(`   database size: ${size}`);
  const pod = await stack.startPod({ image: target, label: "history", port });
  timed({ what: `0.149.0 -> new with ${count} runs (${size}), until ready`, ms: await pod.ready({ timeoutMs: 900_000 }) });
  await checks.check("a large history is still there", async () => {
    const history = z.object({ total: z.number() }).loose().parse(
      await createClient({ baseUrl: pod.baseUrl, headers: seeded.adminHeaders }).call({
        path: "healthcheck/v1/getDetailedHistory",
        input: { systemId: seeded.ids.database, configurationId: seeded.ids.flakyCheck, limit: 5, sortOrder: "desc" },
      }),
    );
    expectThat(history.total >= count, `${history.total} of ${count} runs`);
  });
  await assertCleanLogs({ checks, pod, what: "large history" });
  await keepLogs({ pod });
  await pod.remove();
}

const RUNNERS: Record<PathName, (scenario: Scenario) => Promise<void>> = {
  direct: runDirect,
  rolling: runRolling,
  candidate: runCandidate,
  "candidate-fresh": runFreshCandidate,
  "new-satellite": runNewSatellite,
  history: runHistory,
};

const upstream = await startUpstream();
const stack = await startStack();
const cleanUps: (() => Promise<void>)[] = [];
const stop = async (): Promise<void> => {
  await stack.close();
  for (const cleanUp of cleanUps) await cleanUp();
  await upstream.close();
};
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => void stop().finally(() => process.kill(process.pid, "SIGKILL")));
}

/** The image to start for `image`, removed again at the end. */
const stamp = async ({ image }: { image: string }): Promise<string> => {
  const stamped = await withNextVersion({ image, runId: stack.runId });
  cleanUps.push(stamped.cleanUp);
  return stamped.image;
};
let target = "";
let browserTarget = "";

const failures: string[] = [];
try {
  target = await stamp({ image: options.to });
  if (browserImage) browserTarget = await stamp({ image: browserImage });
  step(`seed: ${options.from}`);
  const old = await stack.startPod({ image: options.from, label: "seed" });
  timed({ what: "0.149.0 first start, until ready", ms: await old.ready() });
  const seeded = await seedOld({ pod: old, image: options.from, stack, upstream }).catch(async (error: unknown) => {
    await keepLogs({ pod: old });
    throw error;
  });
  const port = Number(new URL(old.baseUrl).port);
  const satellite = await startOldSatellite({ stack, seeded, port, label: "seed-sat" });
  // A while of real operation: healthy and failing runs, notifications, runs of
  // automations, scrapes and pushed telemetry, all written by the old release.
  await pushTelemetry({ baseUrl: old.baseUrl, seeded, marker: "before the upgrade" });
  await Bun.sleep(35_000);
  upstream.setFlakyDown({ down: true });
  await Bun.sleep(35_000);
  upstream.setFlakyDown({ down: false });
  await satellite.stop();
  await old.stop();
  await keepLogs({ pod: old });
  const oldImage = await stack.commit({ pod: old, label: "old" });
  await old.remove();
  await satellite.remove();
  await leaveOldJobs({ stack, image: options.from, seed: seeded.queue, positional: true });
  await stack.snapshot({ name: "seeded" });

  for (const name of paths) {
    await stack.restore({ name: "seeded" });
    upstream.webhooks.length = 0;
    const checks = createChecks();
    try {
      await RUNNERS[name]({ stack, upstream, seeded, port, checks, oldImage });
    } catch (error) {
      checks.results.push({ name: "the path completes", error: String(error) });
    }
    await stack.removePods();
    step(`${name}: ${checks.results.filter((result) => !result.error).length} of ${checks.results.length} checks passed`);
    for (const { name: check, error } of checks.results) {
      console.log(`   ${error ? "FAIL" : "ok  "} ${check}${error ? `\n        ${error.replaceAll("\n", "\n        ")}` : ""}`);
      if (error) failures.push(`${name}: ${check}`);
    }
  }
} finally {
  await stop();
}

console.log("\n== timings");
for (const { what, ms } of timings) console.log(`   ${(ms / 1000).toFixed(1).padStart(7)} s  ${what}`);
if (failures.length > 0) {
  console.error(`\n${failures.length} upgrade check(s) failed:\n${failures.map((failure) => ` - ${failure}`).join("\n")}`);
  process.exitCode = 1;
} else {
  console.log("\nThe upgrade is seamless.");
}
