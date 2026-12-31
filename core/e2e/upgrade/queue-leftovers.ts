/**
 * What an old release leaves in Redis when it stops: waiting, delayed, repeating
 * and failed jobs, and finished ones it never removed. Some are a minute old,
 * some sat there for weeks (0.x used the queue in memory after every restart, so
 * whatever was in Redis then stayed there).
 *
 * The jobs are written by the queue code of the OLD image, and their data is
 * what that release really enqueued: jobs it finished are put back into the
 * queue. Only their age is set afterwards.
 */
import { z } from "zod";
import { createClient, type ApiClient } from "./client";
import type { Pod, Stack } from "./stack";
import type { Upstream } from "./upstream";
import { eventually, expectThat, type Checks } from "./verify";

export const QUEUE_PREFIX = "checkstack-prod:";
/** Two incidents whose events are put back into the queue, with this age. */
const FRESH = "Waited a minute";
const STALE = "Waited three weeks";
const FAILED_REASON = "gave up on the old release";
const STALE_HOOK = "/hook/stale-wait";
/** What automations react to; signals only refresh browsers. */
const isEvent = ({ queue }: { queue: string }): boolean => /entity/i.test(queue);
const THREE_WEEKS_MS = 21 * 86_400_000;
const FINISHED_JOBS = 1500;

const foundSchema = z.array(z.object({ queue: z.string(), data: z.unknown() }));
type FoundJob = z.infer<typeof foundSchema>[number];

/** Runs in the old image, next to its own queue plugin. */
const SCRIPT = `
const { Queue, Worker } = await import("bullmq");
const { BullMQQueue } = await import("/app/plugins/queue-bullmq-backend/src/bullmq-queue.ts");
const { redis, prefix, op } = JSON.parse(process.env.LEFTOVERS);
const options = { connection: redis, prefix };
const probe = new Queue("probe", options);
// The client of BullMQ differs between the releases.
const client = new Bun.RedisClient("redis://" + redis.host + ":" + redis.port);
const send = (...args) => client.send(args[0], args.slice(1).map(String));
const names = async () => {
  const start = prefix + ":";
  const keys = await send("KEYS", start + "*:meta");
  return keys.map((key) => key.slice(start.length, -":meta".length)).filter((name) => name !== "probe" && !name.includes(":"));
};
const old = (name) => new BullMQQueue(name, { ...redis, keyPrefix: prefix, concurrency: 10 });
const enqueue = (queue, data, options) => op.positional ? queue.enqueue(data, options) : queue.enqueue({ data, options });
const drain = async ({ name, count, handler }) => {
  let seen = 0;
  const done = Promise.withResolvers();
  const worker = new Worker(name, async (job) => handler(job), { ...options, concurrency: 50 });
  const next = () => { if (++seen >= count) done.resolve(); };
  worker.on("completed", next);
  worker.on("failed", next);
  await done.promise;
  await worker.close();
};
let result = null;
if (op.kind === "find") {
  result = [];
  for (const name of await names()) {
    const queue = new Queue(name, options);
    for (const job of await queue.getJobs(["completed", "waiting", "active", "delayed", "failed"], 0, 2000)) {
      if (job && JSON.stringify(job.data).includes(op.marker)) result.push({ queue: name, data: job.data });
    }
    await queue.close();
  }
} else {
  const queue = old(op.eventQueue);
  for (let i = 0; i < op.finished; i++) await enqueue(queue, { finished: i });
  await drain({ name: op.eventQueue, count: op.finished, handler: async () => {} });
  for (let i = 0; i < 2; i++) await enqueue(queue, { failed: i });
  await drain({ name: op.eventQueue, count: 2, handler: async () => { throw new Error(op.failedReason); } });
  await queue.stop();
  for (const { queue: name, data, ageMs } of op.waiting) {
    const target = old(name);
    const id = await enqueue(target, data);
    await send("HSET", prefix + ":" + name + ":" + id, "timestamp", String(Date.now() - ageMs));
    await target.stop();
  }
  const checks = old("health-checks");
  const recurring = { jobId: "healthcheck:deleted-check:deleted-system", intervalSeconds: 5 };
  const data = { configId: crypto.randomUUID(), systemId: crypto.randomUUID() };
  if (op.positional) await checks.scheduleRecurring(data, recurring);
  else await checks.scheduleRecurring({ data, options: recurring });
  await checks.stop();
  // The timers of the runs that wait.
  const timers = old("automation-delay");
  for (const { runId, waitLockId, seconds } of op.waits) await enqueue(timers, { runId, waitLockId }, { startDelay: seconds });
  await timers.stop();
  // One of them was due weeks ago.
  let moved = 0;
  const delayed = prefix + ":automation-delay:delayed";
  for (const id of await send("ZRANGE", delayed, 0, -1)) {
    const key = prefix + ":automation-delay:" + id;
    if (!op.staleRunIds.includes(JSON.parse(await send("HGET", key, "data")).runId)) continue;
    const timestamp = Number(await send("HGET", key, "timestamp")) - op.staleMs;
    await send("HSET", key, "timestamp", String(timestamp));
    await send("ZADD", delayed, String((timestamp + Number(await send("HGET", key, "delay"))) * 0x1000), id);
    moved++;
  }
  result = { moved };
}
await probe.close();
console.log("RESULT" + JSON.stringify(result));
process.exit(0);
`;

async function inOldImage({
  stack,
  image,
  op,
}: {
  stack: Stack;
  image: string;
  op: Record<string, unknown>;
}): Promise<unknown> {
  const out = await stack.runScript({
    image,
    workdir: "/app/plugins/queue-bullmq-backend",
    script: SCRIPT,
    env: {
      LEFTOVERS: JSON.stringify({
        redis: { host: "host.docker.internal", port: stack.redisPort, db: 0 },
        prefix: QUEUE_PREFIX,
        op,
      }),
    },
  });
  const line = out.split("\n").find((entry) => entry.startsWith("RESULT"));
  if (!line) throw new Error(`the queue script printed no result: ${out.slice(-2000)}`);
  return JSON.parse(line.slice("RESULT".length));
}

const idSchema = z.object({ id: z.string() }).loose();

interface Waited {
  title: string;
  incidentId: string;
  jobs: FoundJob[];
}

export interface QueueSeed {
  fresh: Waited;
  stale: Waited;
  staleRunId: string;
  /** Where the automation about incidents reports to. */
  hookPath: string;
}

/**
 * Let a running old release put real work into Redis: an event with an
 * automation behind it, and a run that waits. Leaves nothing running that the
 * later checks could mistake for the replayed jobs.
 */
export async function seedRedisQueue({
  pod,
  admin,
  stack,
  image,
  upstream,
  runAs,
  systemId,
  versioned,
}: {
  pod: Pod;
  admin: ApiClient;
  stack: Stack;
  image: string;
  upstream: Upstream;
  runAs: string;
  systemId: string;
  /** 0.x has no versioned paths. */
  versioned: boolean;
}): Promise<QueueSeed> {
  const call = (procedure: string, input: unknown): Promise<unknown> =>
    admin.call({ path: versioned ? procedure.replace("/", "/v1/") : procedure, input });
  // The old releases use the queue in memory after a start until somebody saves
  // the settings again.
  await call("queue/updateConfiguration", {
    pluginId: "bullmq",
    config: { host: "host.docker.internal", port: stack.redisPort, keyPrefix: QUEUE_PREFIX, concurrency: 10 },
  });
  // Parallel: other checks create incidents at the same time, and the default
  // mode skips an event while a run is active.
  const automation = async ({ name, event, actions }: { name: string; event: string; actions: unknown[] }): Promise<string> =>
    idSchema.parse(
      await call("automation/createAutomation", {
        name,
        runAs,
        definition: { name, mode: "parallel", max_runs: 10, triggers: [{ id: "start", event }], actions },
      }),
    ).id;
  const send = ({ path, body }: { path: string; body: string }): unknown => ({
    id: "hook",
    action: "integration-webhook.send",
    config: { url: `${upstream.url}${path}`, method: "POST", body },
  });
  // An instance can have been filled by both releases; each has its own.
  const hookPath = `/hook/replayed-${versioned ? "rc" : "0x"}`;
  await automation({
    name: `Tell about incidents (${versioned ? "rc" : "0.x"})`,
    event: "incident.created",
    actions: [send({ path: hookPath, body: '{"incident":"{{ trigger.payload.incidentId }}"}' })],
  });

  const waited = async ({ title }: { title: string }): Promise<Waited> => {
    const incident = idSchema.parse(
      await call("incident/createIncident", { title, severity: "minor", systemIds: [systemId] }),
    );
    const jobs = await jobsAbout({ stack, image, marker: incident.id, title });
    await call("incident/resolveIncident", { id: incident.id });
    return { title, incidentId: incident.id, jobs };
  };
  // One after the other: rc.18 cannot number incidents whose rows were written
  // in another order than they were created in.
  const fresh = await waited({ title: FRESH });
  const stale = await waited({ title: STALE });
  console.log(`   jobs to replay from: ${[...new Set(fresh.jobs.map(({ queue }) => queue))].join(", ")}`);

  // The old releases lose the schedules of checks when the queue is switched;
  // a restart brings them back, and the queue in memory with them.
  await pod.restart();
  await pod.ready();
  const waiting = await automation({
    name: "Follow up much later",
    event: "maintenance.created",
    actions: [{ delay: { seconds: 600 } }, send({ path: STALE_HOOK, body: "{}" })],
  });
  const run = z.object({ runId: z.string() }).loose().parse(
    await call("automation/manualRun", { automationId: waiting, triggerId: "start", payload: { title: "Planned" } }),
  );
  return {
    fresh,
    stale,
    staleRunId: run.runId,
    hookPath,
  };
}

/**
 * The jobs about an event, once the old release has put them all into Redis: the
 * event is there and nothing was added since the last look.
 */
async function jobsAbout({
  stack,
  image,
  marker,
  title,
}: {
  stack: Stack;
  image: string;
  marker: string;
  title: string;
}): Promise<FoundJob[]> {
  const deadline = Date.now() + 60_000;
  let before = -1;
  for (;;) {
    const jobs = await findJobs({ stack, image, marker });
    if (jobs.length === before && jobs.some((job) => isEvent(job))) return jobs;
    if (Date.now() > deadline) {
      throw new Error(`the event about ${title} is not in Redis; found: ${jobs.map(({ queue }) => queue).join(", ")}`);
    }
    before = jobs.length;
    await Bun.sleep(1000);
  }
}

/** The jobs the old release ran for an event, by the queue they were in. */
export async function findJobs({ stack, image, marker }: { stack: Stack; image: string; marker: string }): Promise<FoundJob[]> {
  return foundSchema.parse(await inOldImage({ stack, image, op: { kind: "find", marker } }));
}

/** The jobs once more, as if they had been put there that long ago. */
const again = ({ waited, ageMs }: { waited: Waited; ageMs: number }) =>
  waited.jobs.map(({ queue, data }) => ({
    queue,
    ageMs,
    data: JSON.parse(
      JSON.stringify(data)
        // A change of its own: the release already handled the first one.
        .replaceAll(/"changeId":"[^"]+"/g, `"changeId":"${crypto.randomUUID()}"`)
        .replaceAll(/"occurredAt":"[^"]+"/g, `"occurredAt":"${new Date(Date.now() - ageMs).toISOString()}"`),
    ) as unknown,
  }));

/** Call it with no pod running. */
export async function leaveOldJobs({
  stack,
  image,
  seed: { fresh, stale, staleRunId },
  positional,
}: {
  stack: Stack;
  image: string;
  seed: QueueSeed;
  /** The 0.x queue interface takes positional arguments. */
  positional: boolean;
}): Promise<void> {
  const event = fresh.jobs.find((job) => isEvent(job));
  if (!event) throw new Error("the seed found no event");
  const held = await stack.sql({
    text: "select run_id || ' ' || id || ' ' || greatest(1, ceil(extract(epoch from (timeout_at - now())))) from plugin_automation.automation_wait_locks where kind = 'delay'",
  });
  const waits = held.split("\n").map((line) => {
    const [runId, waitLockId, seconds] = line.split(" ");
    return { runId, waitLockId, seconds: Number(seconds) };
  });
  if (!waits.some(({ runId }) => runId === staleRunId)) throw new Error("the old release does not hold the waiting run");
  const { moved } = z.object({ moved: z.number() }).parse(
    await inOldImage({
      stack,
      image,
      op: {
        kind: "leave",
        positional,
        eventQueue: event.queue,
        finished: FINISHED_JOBS,
        failedReason: FAILED_REASON,
        waiting: [
          ...again({ waited: stale, ageMs: THREE_WEEKS_MS }),
          ...again({ waited: fresh, ageMs: 60_000 }),
        ],
        staleRunIds: [staleRunId],
        staleMs: THREE_WEEKS_MS,
        waits,
      },
    }),
  );
  if (moved !== 1) throw new Error("the waiting run has no job in Redis");
  await stack.sql({
    text: `update plugin_automation.automation_runs set started_at = started_at - interval '21 days' where id = '${staleRunId}';
      update plugin_automation.automation_wait_locks set created_at = created_at - interval '21 days', timeout_at = timeout_at - interval '21 days' where run_id = '${staleRunId}';
      update plugin_automation.automation_run_state set last_heartbeat_at = last_heartbeat_at - interval '21 days' where run_id = '${staleRunId}'`,
  });
}

const keysOf = async ({ stack, pattern }: { stack: Stack; pattern: string }): Promise<string[]> => {
  const found = await stack.redis({ command: ["--scan", "--pattern", `${QUEUE_PREFIX}:${pattern}`] });
  return found.split("\n").filter(Boolean);
};

/** The runs of the automations about incidents, and the queue that starts them. */
async function whereItWent({ stack }: { stack: Stack }): Promise<string> {
  const runs = await stack.sql({
    text: "select a.name, r.status, r.started_at, r.error_message from plugin_automation.automation_runs r join plugin_automation.automations a on a.id = r.automation_id where a.name like 'Tell about incidents%' order by r.started_at",
  });
  const route = "automation.entity.changed:group:automation.automation-entity-route";
  const states: string[] = [];
  for (const key of await keysOf({ stack, pattern: `${route}:*` })) {
    const state = key.slice(`${QUEUE_PREFIX}:${route}:`.length);
    if (state !== "completed" && state !== "failed") continue;
    const count = await stack.redis({ command: ["ZCARD", key] });
    states.push(`${state} ${count.trim()}`);
  }
  return `runs: ${runs.trim() || "none"}; routed: ${states.join(", ") || "none"}`;
}

/**
 * Needs about a minute: that long after a start the leftovers are cleaned up.
 * What says that something happened once, or not at all, is judged after
 * `settled`, so the new release had as long as the path runs to do otherwise.
 */
export async function verifyLeftovers({
  checks,
  baseUrl,
  adminHeaders,
  stack,
  upstream,
  queue: { hookPath, fresh, stale },
  since = 0,
  oldPodRuns = false,
  settled,
}: {
  checks: Checks;
  baseUrl: string;
  adminHeaders: Record<string, string>;
  stack: Stack;
  upstream: Upstream;
  queue: QueueSeed;
  /** How many webhooks had arrived when the new release started. */
  since?: number;
  /** 0.x itself continues a run that is weeks late, so with one running that says nothing. */
  oldPodRuns?: boolean;
  /** Whatever else the path verifies on the new release meanwhile. */
  settled?: Promise<unknown>;
}): Promise<void> {
  const admin: ApiClient = createClient({ baseUrl, headers: adminHeaders });
  const arrived = () => upstream.webhooks.slice(since);
  const about = ({ incidentId }: Waited): number =>
    arrived().filter((hook) => hook.path === hookPath && hook.body.includes(incidentId)).length;

  const once = checks.check("an event that waited in Redis for a minute starts its automation once", async () => {
    // The new release has been busy with the rest of the path since it started,
    // and has as long to get to this as that takes.
    try {
      await eventually({ what: "the webhook about it", timeoutMs: 300_000, check: async () => about(fresh) > 0 });
    } catch (error) {
      // The event was lost or its run failed, and the containers are removed
      // with the path: say here which of the two it was.
      throw new Error(`${String(error)}; ${await whereItWent({ stack })}`);
    }
    await settled;
    // Not a wait for something: it proves that nothing happens a second time.
    await Bun.sleep(5000);
    expectThat(about(fresh) === 1, `${about(fresh)} webhooks`);
  });
  const failedKept = checks.check("failed jobs stay on record and are not run again", async () => {
    await settled;
    const page = z
      .object({ items: z.array(z.object({ failedReason: z.string().optional() }).loose()) })
      .loose()
      .parse(await admin.call({ path: "queue/v1/listJobs", input: { state: "failed", limit: 100, offset: 0 } }));
    const failed = page.items.filter(({ failedReason }) => failedReason === FAILED_REASON);
    expectThat(failed.length === 2, `${failed.length} of 2 listed: ${JSON.stringify(page).slice(0, 600)}`);
  });
  const cleaned = checks.check("finished jobs the old release never removed are cleaned up", () =>
    eventually({
      what: "fewer than 100 finished jobs in Redis",
      timeoutMs: 180_000,
      check: async () => {
        let left = 0;
        for (const key of await keysOf({ stack, pattern: "*:completed" })) {
          // The new release keeps its own finished jobs for an hour, one level deeper.
          if (key.slice(QUEUE_PREFIX.length + 1).split(":").length !== 2) continue;
          left += Number(await stack.redis({ command: ["ZCARD", key] }));
        }
        if (left >= 100) throw new Error(`${left} left`);
        return true;
      },
    }),
  );
  await Promise.all([once, failedKept, cleaned, settled]);
  await checks.check("nobody is told about what happened three weeks ago", async () => {
    const told = arrived().filter((hook) => hook.body.includes(stale.title) || hook.body.includes(stale.incidentId) || (hook.path === STALE_HOOK && !oldPodRuns));
    expectThat(told.length === 0, JSON.stringify(told).slice(0, 600));
  });
}

/** How often a check with one schedule ran in the last minute; more than one schedule would double it. */
export async function runsPerMinute({
  stack,
  configurationId,
}: {
  stack: Stack;
  configurationId: string;
}): Promise<number> {
  return Number(
    await stack.sql({
      text: `select count(*) from plugin_healthcheck.health_check_runs where configuration_id = '${configurationId}' and timestamp > now() - interval '60 seconds'`,
    }),
  );
}
