import { beforeEach, describe, expect, it } from "bun:test";
import type { UsageReport } from "@checkstack/usage-reporting-common/report";
import { handleRequest } from "./handler";
import { createFakeD1, type FakeD1 } from "./fake-d1.test-utils";
import { installationUuid, makeReport, NOW } from "./fixtures";
import {
  aggregateInsights,
  renderPrometheus,
  timingSafeEqual,
  type MetricFamily,
} from "./insights";
import type { StoredReport } from "./stored-reports";

function row({ report }: { report: UsageReport }): StoredReport {
  return {
    installationId: report.installationId,
    periodStart: report.periodStart,
    payload: JSON.stringify(report),
  };
}

function family({ families, name }: { families: MetricFamily[]; name: string }) {
  const found = families.find((entry) => entry.name === name);
  if (!found) throw new Error(`missing ${name}`);
  return found.samples;
}

describe("aggregateInsights", () => {
  it("counts every installation without folding small buckets", async () => {
    const rows = [
      row({ report: makeReport({ installationId: installationUuid({ n: 1 }), version: "1.0.0" }) }),
      row({ report: makeReport({ installationId: installationUuid({ n: 2 }), version: "1.1.0", deployment: "kubernetes" }) }),
    ];
    const families = await aggregateInsights({ rows, until: NOW });
    expect(family({ families, name: "checkstack_usage_installations_by_version" })).toEqual([
      { labels: { version: "1.0.0" }, value: 1 },
      { labels: { version: "1.1.0" }, value: 1 },
    ]);
    expect(family({ families, name: "checkstack_usage_installations_by_deployment" })).toContainEqual({
      labels: { deployment: "kubernetes" },
      value: 1,
    });
  });

  it("uses each installation's latest report for breakdowns", async () => {
    const id = installationUuid({ n: 1 });
    const rows = [
      row({ report: makeReport({ installationId: id, periodStart: "2026-12-01T00:00:00.000Z", version: "0.9.0" }) }),
      row({ report: makeReport({ installationId: id, periodStart: "2026-12-08T00:00:00.000Z", version: "1.0.0" }) }),
    ];
    const families = await aggregateInsights({ rows, until: NOW });
    expect(family({ families, name: "checkstack_usage_installations_by_version" })).toEqual([
      { labels: { version: "1.0.0" }, value: 1 },
    ]);
  });

  it("reports active installations per window", async () => {
    const rows = [
      row({ report: makeReport({ installationId: installationUuid({ n: 1 }), periodStart: "2026-12-08T13:00:00.000Z" }) }),
      row({ report: makeReport({ installationId: installationUuid({ n: 2 }), periodStart: "2026-12-04T00:00:00.000Z" }) }),
      row({ report: makeReport({ installationId: installationUuid({ n: 3 }), periodStart: "2026-11-20T00:00:00.000Z" }) }),
    ];
    const families = await aggregateInsights({ rows, until: NOW });
    const active = family({ families, name: "checkstack_usage_active_installations" });
    expect(active).toContainEqual({ labels: { window: "1d" }, value: 1 });
    expect(active).toContainEqual({ labels: { window: "7d" }, value: 2 });
    expect(active).toContainEqual({ labels: { window: "30d" }, value: 3 });
  });

  it("sums usage counters over the last 7 days only", async () => {
    const rows = [
      row({ report: makeReport({ installationId: installationUuid({ n: 1 }), features: { "incident.incidents_opened": 4 } }) }),
      row({ report: makeReport({ installationId: installationUuid({ n: 2 }), features: { "incident.incidents_opened": 1 } }) }),
      row({
        report: makeReport({
          installationId: installationUuid({ n: 3 }),
          periodStart: "2026-11-25T00:00:00.000Z",
          features: { "incident.incidents_opened": 100 },
        }),
      }),
    ];
    const families = await aggregateInsights({ rows, until: NOW });
    expect(family({ families, name: "checkstack_usage_feature_count" })).toEqual([
      { labels: { feature: "incident.incidents_opened" }, value: 5 },
    ]);
    expect(family({ families, name: "checkstack_usage_feature_installations" })).toEqual([
      { labels: { feature: "incident.incidents_opened" }, value: 2 },
    ]);
  });

  it("aggregates error fingerprints by plugin, class and location", async () => {
    const report: UsageReport = {
      ...makeReport({ level: "errors" }),
      errors: {
        fingerprints: [
          { kind: "backend", errorClass: "TypeError", locationHash: "0123456789abcdef", pluginId: "catalog", count: 3 },
        ],
      },
    };
    const families = await aggregateInsights({ rows: [row({ report })], until: NOW });
    expect(family({ families, name: "checkstack_usage_error_count" })).toEqual([
      {
        labels: { kind: "backend", plugin: "catalog", error_class: "TypeError", location: "0123456789abcdef" },
        value: 3,
      },
    ]);
  });

  it("never emits an installation id", async () => {
    const id = installationUuid({ n: 42 });
    const text = renderPrometheus({
      families: await aggregateInsights({ rows: [row({ report: makeReport({ installationId: id }) })], until: NOW }),
    });
    expect(text).not.toContain(id);
  });

  it("skips rows that do not parse", async () => {
    const families = await aggregateInsights({
      rows: [{ installationId: installationUuid({ n: 1 }), periodStart: "2026-12-08T00:00:00.000Z", payload: "{" }],
      until: NOW,
    });
    expect(family({ families, name: "checkstack_usage_active_installations" })).toContainEqual({
      labels: { window: "30d" },
      value: 0,
    });
  });
});

describe("renderPrometheus", () => {
  it("writes HELP, TYPE and escaped labels", () => {
    const text = renderPrometheus({
      families: [
        {
          name: "m",
          help: "A metric.",
          samples: [
            { labels: { a: 'x"y\\z\nw' }, value: 2 },
            { labels: {}, value: 1 },
          ],
        },
      ],
    });
    expect(text).toBe(`# HELP m A metric.\n# TYPE m gauge\nm{a="x\\"y\\\\z\\nw"} 2\nm 1\n`);
  });
});

describe("timingSafeEqual", () => {
  it("compares by value", () => {
    expect(timingSafeEqual({ a: "abc", b: "abc" })).toBe(true);
    expect(timingSafeEqual({ a: "abc", b: "abd" })).toBe(false);
    expect(timingSafeEqual({ a: "abc", b: "abcd" })).toBe(false);
    expect(timingSafeEqual({ a: "", b: "" })).toBe(true);
  });
});

describe("GET /v1/metrics", () => {
  let db: FakeD1;
  beforeEach(() => {
    db = createFakeD1();
  });

  function get({ token, authorization }: { token?: string; authorization?: string }) {
    return handleRequest({
      request: new Request("https://usage.checkstack.dev/v1/metrics", {
        headers: authorization ? { authorization } : {},
      }),
      env: { DB: db, INSIGHTS_TOKEN: token },
      now: NOW,
    });
  }

  it("does not exist without a configured token", async () => {
    expect((await get({ authorization: "Bearer anything" })).status).toBe(404);
    expect((await get({ token: "  ", authorization: "Bearer  " })).status).toBe(404);
  });

  it("rejects a missing or wrong token", async () => {
    expect((await get({ token: "secret-token" })).status).toBe(401);
    const wrong = await get({ token: "secret-token", authorization: "Bearer nope" });
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get("www-authenticate")).toContain("Bearer");
    expect((await get({ token: "secret-token", authorization: "Basic secret-token" })).status).toBe(401);
  });

  it("serves Prometheus text with the right token and never caches it", async () => {
    await handleRequest({
      request: new Request("https://usage.checkstack.dev/v1/report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(makeReport()),
      }),
      env: { DB: db },
      now: NOW,
    });
    const response = await get({ token: "secret-token", authorization: "Bearer secret-token" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain; version=0.0.4");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const text = await response.text();
    expect(text).toContain('checkstack_usage_active_installations{window="30d"} 1');
    expect(text).toContain('checkstack_usage_installations_by_version{version="1.0.0"} 1');
  });
});
