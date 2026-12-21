import { describe, expect, it } from "bun:test";
import { drizzle } from "drizzle-orm/node-postgres";
import type { SafeDatabase } from "@checkstack/backend-api";
import { integrationAccess } from "@checkstack/integration-common";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import { resolveStoredText } from "@checkstack/common";
import { normalizeStory, canReadProblemOfKind, staticGateFacts } from "@checkstack/problems-common";
import {
  webhookDeliveryAlertType,
  webhookDeliveryProblem,
  webhookEndpointOf,
} from "@checkstack/integration-webhook-common";
import {
  buildWebhookDeliveryStory,
  createDeliveryHealthTracker,
  describeLastResponse,
  evidenceError,
  failureUpsert,
  successReset,
  type EndpointHealthStore,
  type FailureRecord,
} from "./delivery-health";
import { buildWebhookProblemDispatch } from "./problems";
import * as schema from "./schema";

const MIN = 60_000;
const URL_WITH_TOKEN = "https://hooks.example.com/services/T000/B000/s3cr3tToken?x=1";
const ENDPOINT = "https://hooks.example.com";

/**
 * A store with the Postgres store's semantics (atomic +1, conditional reset),
 * SHARED by every tracker built on it - like the one table every pod writes.
 */
function createSharedStore(): EndpointHealthStore & { rows: Map<string, FailureRecord & { n: number }> } {
  const rows = new Map<string, FailureRecord & { n: number }>();
  return {
    rows,
    recordFailure: async (record) => {
      const n = (rows.get(record.endpoint)?.n ?? 0) + 1;
      rows.set(record.endpoint, { ...record, n });
      return { consecutiveFailures: n };
    },
    recordSuccess: async ({ endpoint }) => {
      const row = rows.get(endpoint);
      if (!row || row.n === 0) return { wasFailing: false };
      rows.set(endpoint, { ...row, n: 0 });
      return { wasFailing: true };
    },
  };
}

function harness() {
  const sent: Array<ReturnType<typeof buildWebhookProblemDispatch>> = [];
  const sim = createInMemoryProblems({ kind: webhookDeliveryProblem, notify: async (context) => void sent.push(buildWebhookProblemDispatch({ context })), defaultFollowerUserIds: ["admin-1"] });
  const store = createSharedStore();
  const warnings: string[] = [];
  const logger = { warn: (msg: string) => void warnings.push(msg) };
  // Two "pods" sharing one store.
  const podA = createDeliveryHealthTracker({ store, problems: sim.handle, logger });
  const podB = createDeliveryHealthTracker({ store, problems: sim.handle, logger });
  const fail = (pod = podA, status: number | null = 503) =>
    pod.observe({
      url: URL_WITH_TOKEN,
      outcome: { ok: false, status, error: `HTTP ${status}: down at ${URL_WITH_TOKEN} s3cr3tToken` },
      automationId: "auto-1",
      runId: `run-${sim.now()}`,
      secrets: ["s3cr3tToken"],
      at: sim.date(),
    });
  const succeed = (pod = podA) =>
    pod.observe({
      url: URL_WITH_TOKEN,
      outcome: { ok: true, status: 200 },
      automationId: "auto-1",
      runId: "run-ok",
      secrets: [],
      at: sim.date(),
    });
  return { sim, sent, store, warnings, podA, podB, fail, succeed };
}

describe("Webhook deliveries failing problem", () => {
  it("opens on the 3rd failure in a row, counted across pods, not before", async () => {
    const { sim, sent, podA, podB, fail } = harness();
    await fail(podA);
    await fail(podB);
    expect(sim.problems()).toHaveLength(0);
    await fail(podA);
    const [problem] = sim.problems();
    expect(problem?.state).toBe("open");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.alertTypeId).toBe(webhookDeliveryAlertType.alertTypeId);
    expect(sent[0]!.defaultFollowerUserIds).toEqual(["admin-1"]);
    expect(sent[0]!.idempotencyKey).toMatch(/^problem:/);
    expect(sent[0]!.title).toBe(`Webhook deliveries to ${ENDPOINT} are failing`);
  });

  it("keys on the endpoint origin only and keeps tokens out of key and evidence", async () => {
    const { sim, fail } = harness();
    for (let i = 0; i < 3; i++) await fail();
    const active = await sim.handle.findActive({ endpoint: ENDPOINT });
    expect(active).not.toBeNull();
    const evidence = sim.messages[0]!.context.problem.evidenceLatest;
    expect(evidence).toMatchObject({
      endpoint: ENDPOINT,
      lastStatus: 503,
      consecutiveFailures: 3,
      automationId: "auto-1",
    });
    const serialized = JSON.stringify(sim.messages[0]!.context.problem);
    expect(serialized).not.toContain("s3cr3tToken");
    expect(serialized).not.toContain("/services/");
  });

  it("a success after the streak clears it; it closes after 5 minutes with one recovered message", async () => {
    const { sim, sent, fail, succeed } = harness();
    for (let i = 0; i < 3; i++) await fail();
    await sim.advance(MIN);
    await succeed();
    expect(sim.problems()[0]!.state).toBe("recovering");
    await sim.advance(5 * MIN);
    expect(sim.problems()[0]!.state).toBe("closed");
    expect(sent.map((s) => s.title)).toEqual([
      `Webhook deliveries to ${ENDPOINT} are failing`,
      `Webhook deliveries work again: ${ENDPOINT}`,
    ]);
    expect(sent[1]!.importance).toBe("info");
  });

  it("a success resets the streak, so failures must be in a row", async () => {
    const { sim, fail, succeed } = harness();
    await fail();
    await fail();
    await succeed();
    await fail();
    await fail();
    expect(sim.problems()).toHaveLength(0);
  });

  it("network errors count (no status) and the healthy path reports nothing", async () => {
    const { sim, fail, succeed } = harness();
    await succeed();
    expect(sim.problems()).toHaveLength(0);
    for (let i = 0; i < 3; i++) await fail(undefined, null);
    expect(sim.messages[0]!.context.problem.evidenceLatest.lastStatus).toBeNull();
  });

  it("is best-effort: a store outage never throws into the delivery", async () => {
    const { sim, warnings } = harness();
    const tracker = createDeliveryHealthTracker({
      store: {
        recordFailure: async () => {
          throw new Error("db down");
        },
        recordSuccess: async () => {
          throw new Error("db down");
        },
      },
      problems: sim.handle,
      logger: { warn: (msg: string) => void warnings.push(msg) },
    });
    await tracker.observe({
      url: URL_WITH_TOKEN,
      outcome: { ok: false, status: 500, error: "x" },
      automationId: "a",
      runId: "r",
      secrets: [],
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(ENDPOINT);
  });

  it("is readable only by integration managers (admin kind)", () => {
    const key = { endpoint: ENDPOINT };
    const can = (facts: ReturnType<typeof staticGateFacts>) =>
      canReadProblemOfKind({ kind: webhookDeliveryProblem, key, facts });
    expect(can(staticGateFacts({ rules: [integrationAccess.manage] }))).toBe(true);
    expect(can(staticGateFacts({ rules: [integrationAccess.read] }))).toBe(false);
    expect(can(staticGateFacts({}))).toBe(false);
    expect(can(staticGateFacts({ isService: true }))).toBe(true);
    expect(webhookDeliveryProblem.defaultFollowers).toBe("gate-rule-holders");
  });
});

describe("webhookEndpointOf", () => {
  it("keeps scheme, host and port only", () => {
    expect(webhookEndpointOf({ url: "https://a.example.com:8443/p/q?t=1#f" })).toBe(
      "https://a.example.com:8443",
    );
    expect(webhookEndpointOf({ url: "not a url" })).toBeNull();
    expect(webhookEndpointOf({ url: "ftp://a.example.com/x" })).toBeNull();
  });
});

describe("evidenceError", () => {
  it("shortens the URL to its endpoint, removes credentials and truncates", () => {
    const text = evidenceError({
      error: `failed POST ${URL_WITH_TOKEN} with Bearer abc123 ${"x".repeat(500)}`,
      url: URL_WITH_TOKEN,
      endpoint: ENDPOINT,
      secrets: ["abc123"],
    });
    expect(text).not.toContain("s3cr3tToken");
    expect(text).not.toContain("abc123");
    expect(text).toContain(ENDPOINT);
    expect(text.length).toBeLessThanOrEqual(300);
  });
});

describe("Postgres endpoint health statements (shared, atomic counter)", () => {
  const db = drizzle.mock({ schema }) as unknown as SafeDatabase<typeof schema>;
  const at = new Date("2026-01-01T00:00:00Z");

  it("counts a failure with one atomic upsert (+ 1 in the statement)", () => {
    const { sql } = failureUpsert({
      db,
      record: { endpoint: ENDPOINT, status: 500, error: "x", automationId: "a", runId: "r", at },
    }).toSQL();
    expect(sql).toContain('insert into "webhook_endpoint_health"');
    expect(sql).toContain('on conflict ("endpoint") do update');
    expect(sql).toContain('"consecutive_failures" = "webhook_endpoint_health"."consecutive_failures" + 1');
  });

  it("resets only an endpoint that has a streak", () => {
    const { sql } = successReset({ db, endpoint: ENDPOINT, at }).toSQL();
    expect(sql).toContain('update "webhook_endpoint_health"');
    expect(sql).toContain('"webhook_endpoint_health"."consecutive_failures" > $');
  });
});

describe("Webhook delivery story", () => {
  const base = {
    endpoint: ENDPOINT,
    failing: true,
    consecutiveFailures: 5,
    lastStatus: 502,
    lastError: "Bad gateway",
    automationId: "auto-1",
    runId: "run-1",
  };

  it("names the endpoint and the streak, with the response and error as facts", () => {
    const story = normalizeStory({ story: buildWebhookDeliveryStory(base) });
    expect(resolveStoredText(story.headline)).toBe(
      "Webhook deliveries to 'https://hooks.example.com' failed 5 times in a row",
    );
    const item = story.findings[0]!.items[0]!;
    expect(resolveStoredText(story.findings[0]!.symptom)).toBe("Deliveries are failing");
    expect(resolveStoredText(item.label)).toBe(ENDPOINT);
    expect(item.facts.map((f) => [resolveStoredText(f.field), f.value])).toEqual([
      ["Failed in a row", "5"],
      ["Last response", "HTTP 502 (the receiver had an error)"],
      ["Last error", "Bad gateway"],
    ]);
  });

  it("describes responses in words", () => {
    expect(describeLastResponse({ status: null })).toBe("No response (timeout or connection error)");
    expect(describeLastResponse({ status: 404 })).toBe("HTTP 404 (the receiver rejected the request)");
    expect(describeLastResponse({ status: 302 })).toBe("HTTP 302");
  });

  it("keeps ids stable across reports, reads as recovered and links the last failed run", () => {
    const a = buildWebhookDeliveryStory(base);
    const b = buildWebhookDeliveryStory({ ...base, consecutiveFailures: 9, lastStatus: null });
    const ok = buildWebhookDeliveryStory({ ...base, failing: false, consecutiveFailures: 0 });
    const ids = (s: typeof a) => s.findings.map((g) => [g.id, g.items.map((i) => i.id)]);
    expect(ids(a)).toEqual(ids(b));
    expect(ids(a)).toEqual(ids(ok));
    expect(resolveStoredText(ok.headline)).toBe("Webhook deliveries to 'https://hooks.example.com' work again");
    expect(ok.findings[0]!.items[0]!.state).toBe("ok");
    expect(a.links.map((l) => [l.namespace, l.kindId, l.resourceId, l.role])).toEqual([
      ["automation", "run", "auto-1:run-1", "primary"],
    ]);
    expect(resolveStoredText(a.links[0]!.label)).toBe("Open last failed run");
    expect(buildWebhookDeliveryStory({ ...base, automationId: null, runId: null }).links).toEqual([]);
  });

  it("the tracker sends the story with the bad and clear reports", async () => {
    const sim = createInMemoryProblems({ kind: webhookDeliveryProblem });
    const stories: string[] = [];
    const tracker = createDeliveryHealthTracker({
      store: createSharedStore(),
      problems: {
        ...sim.handle,
        report: async (input) => {
          stories.push(resolveStoredText(input.story!.headline));
          return sim.handle.report(input);
        },
      },
      logger: { warn: () => {} },
    });
    const observe = (ok: boolean) =>
      tracker.observe({
        url: URL_WITH_TOKEN,
        outcome: ok ? { ok: true, status: 200 } : { ok: false, status: 503, error: "down" },
        automationId: "auto-1",
        runId: "run-1",
        secrets: [],
      });
    await observe(false);
    await observe(false);
    await observe(false);
    await observe(true);
    expect(stories).toEqual([
      "Webhook deliveries to 'https://hooks.example.com' failed 3 times in a row",
      "Webhook deliveries to 'https://hooks.example.com' work again",
    ]);
  });
});
