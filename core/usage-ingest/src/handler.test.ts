import { beforeEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { REPORT_SEND_TIME_UTC } from "@checkstack/usage-reporting-common/report";
import {
  handleRequest,
  handleScheduled,
  SNAPSHOT_TIME_UTC,
  type CacheLike,
} from "./handler";
import { createFakeD1, type FakeD1 } from "./fake-d1.test-utils";
import { installationUuid, makeReport, NOW } from "./fixtures";
import { MAX_BODY_BYTES, MAX_NEW_INSTALLATIONS_PER_DAY } from "./validate";

let db: FakeD1;
beforeEach(() => {
  db = createFakeD1();
});

function post({
  body,
  headers = { "content-type": "application/json" },
}: {
  body: unknown;
  headers?: Record<string, string>;
}) {
  return handleRequest({
    request: new Request("https://usage.checkstack.dev/v1/report", {
      method: "POST",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    env: { DB: db },
    now: NOW,
  });
}

function get({ path, cache }: { path: string; cache?: CacheLike }) {
  return handleRequest({
    request: new Request(`https://usage.checkstack.dev${path}`),
    env: { DB: db },
    now: NOW,
    cache,
  });
}

/** A Workers-cache stand-in keyed by URL. */
function createFakeCache(): CacheLike & { entries: Map<string, Response> } {
  const entries = new Map<string, Response>();
  return {
    entries,
    async match(request) {
      return entries.get(request.url)?.clone();
    },
    async put(request, response) {
      entries.set(request.url, response);
    },
  };
}

describe("POST /v1/report", () => {
  it("stores a valid report and answers 202", async () => {
    const response = await post({ body: makeReport() });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ ok: true });
    const row = db.raw.query("SELECT * FROM reports").get() as Record<string, unknown>;
    expect(row.version).toBe("1.0.0");
    expect(row.deployment).toBe("docker");
  });

  it("upserts by (installation, period)", async () => {
    await post({ body: makeReport({ version: "1.0.0" }) });
    await post({ body: makeReport({ version: "1.0.1" }) });
    const rows = db.raw.query("SELECT version FROM reports").all();
    expect(rows).toEqual([{ version: "1.0.1" }]);
  });

  it("rejects an invalid report with 400", async () => {
    const response = await post({ body: { schemaVersion: 1 } });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toContain("Invalid report");
  });

  it("rejects a future schemaVersion with 400", async () => {
    const response = await post({ body: { ...makeReport(), schemaVersion: 7 } });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toContain("schemaVersion");
  });

  it("rejects a non-JSON content type with 415", async () => {
    const response = await post({
      body: makeReport(),
      headers: { "content-type": "text/plain" },
    });
    expect(response.status).toBe(415);
  });

  it("rejects an oversize body with 413", async () => {
    const response = await post({ body: "x".repeat(MAX_BODY_BYTES + 1) });
    expect(response.status).toBe(413);
    expect(db.raw.query("SELECT count(*) AS n FROM reports").get()).toEqual({ n: 0 });
  });

  it("limits an installation to 2 accepted reports per UTC day", async () => {
    const statuses: number[] = [];
    for (const day of ["05", "06", "07"]) {
      const response = await post({
        body: makeReport({ periodStart: `2026-12-${day}T00:00:00.000Z` }),
      });
      statuses.push(response.status);
    }
    expect(statuses).toEqual([202, 202, 429]);
    // Re-sending the same period cannot bypass the limit either.
    expect((await post({ body: makeReport({ periodStart: "2026-12-05T00:00:00.000Z" }) })).status).toBe(429);
    // Another installation is unaffected.
    const other = await post({ body: makeReport({ installationId: installationUuid({ n: 9 }) }) });
    expect(other.status).toBe(202);
  });

  it("accepts an older schema version while a newer one exists", async () => {
    // The current registry only has v1; this pins that v1 is a registered key.
    const response = await post({ body: makeReport() });
    expect(response.status).toBe(202);
    const row = db.raw.query("SELECT schema_version FROM reports").get();
    expect(row).toEqual({ schema_version: 1 });
  });

  it("gives the rate slot back when the report cannot be stored", async () => {
    const failing = {
      ...db,
      prepare: (query: string) => {
        if (query.includes("INSERT INTO reports")) throw new Error("D1 unavailable");
        return db.prepare(query);
      },
    };
    const send = () =>
      handleRequest({
        request: new Request("https://usage.checkstack.dev/v1/report", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(makeReport()),
        }),
        env: { DB: failing },
        now: NOW,
      });
    expect((await send()).status).toBe(500);
    expect((await send()).status).toBe(500);
    expect((await send()).status).toBe(500);
    // Three failed attempts did not use up the 2 daily slots.
    expect((await post({ body: makeReport() })).status).toBe(202);
  });

  it("limits the new installations of a day, not the known ones", async () => {
    const known = installationUuid({ n: 1 });
    const fresh = installationUuid({ n: 2 });
    const reportOf = (installationId: string, day: string) =>
      post({ body: makeReport({ installationId, periodStart: `2026-12-${day}T00:00:00.000Z` }) });
    expect((await reportOf(known, "07")).status).toBe(202);
    const counted = db.raw.query("SELECT count FROM rate_limits WHERE installation_id = 'new-installations'");
    expect(counted.get()).toEqual({ count: 1 });

    db.raw.exec(
      `UPDATE rate_limits SET count = ${MAX_NEW_INSTALLATIONS_PER_DAY} WHERE installation_id = 'new-installations'`,
    );
    expect((await reportOf(fresh, "08")).status).toBe(429);
    expect((await reportOf(known, "08")).status).toBe(202);
    // The refused installation keeps its own daily reports for later.
    expect(db.raw.query("SELECT count FROM rate_limits WHERE installation_id = ?").get(fresh)).toEqual({ count: 0 });
  });

  it("never persists request headers", async () => {
    await post({
      body: makeReport(),
      headers: {
        "content-type": "application/json",
        "user-agent": "secret-agent/9.9",
        "cf-connecting-ip": "203.0.113.77",
        "x-forwarded-for": "198.51.100.5",
      },
    });
    const dump = JSON.stringify(
      ["reports", "daily_stats", "rate_limits"].map((table) =>
        db.raw.query(`SELECT * FROM ${table}`).all(),
      ),
    );
    for (const secret of ["secret-agent", "203.0.113.77", "198.51.100.5"]) {
      expect(dump).not.toContain(secret);
    }
    const columns = (db.raw.query("PRAGMA table_info(reports)").all() as { name: string }[]).map((c) => c.name);
    expect(columns.some((c) => /ip|agent|header/i.test(c))).toBe(false);
  });
});

describe("routing", () => {
  it("404s everything else and other methods", async () => {
    expect((await get({ path: "/nope" })).status).toBe(404);
    expect((await get({ path: "/v1/report" })).status).toBe(404);
    const put = await handleRequest({
      request: new Request("https://usage.checkstack.dev/v1/stats", { method: "PUT", body: "{}" }),
      env: { DB: db },
      now: NOW,
    });
    expect(put.status).toBe(404);
  });
});

describe("GET /v1/stats and /", () => {
  async function seed({ count, version = "1.0.0" }: { count: number; version?: string }) {
    for (let n = 1; n <= count; n++) {
      db.raw.exec("DELETE FROM rate_limits");
      await post({ body: makeReport({ installationId: installationUuid({ n: n + (version === "1.0.0" ? 0 : 100) }), version }) });
    }
  }

  it("serves cached public aggregates with CORS and k-anonymity", async () => {
    await seed({ count: 5 });
    await seed({ count: 2, version: "0.9.0" });
    const response = await get({ path: "/v1/stats" });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    const stats = (await response.json()) as {
      activeInstallations: number;
      versions: { key: string; installations: number }[];
    };
    expect(stats.activeInstallations).toBe(7);
    expect(stats.versions).toEqual([
      { key: "1.0.0", installations: 5 },
      { key: "other", installations: 2 },
    ]);
    expect(JSON.stringify(stats)).not.toContain(installationUuid({ n: 1 }));
  });

  it("serves repeated GETs from the cache without rescanning D1", async () => {
    await seed({ count: 5 });
    const cache = createFakeCache();
    let scans = 0;
    const counting = {
      ...db,
      prepare: (query: string) => {
        if (query.includes("FROM reports")) scans += 1;
        return db.prepare(query);
      },
    };
    const request = () =>
      handleRequest({
        request: new Request("https://usage.checkstack.dev/v1/stats"),
        env: { DB: counting },
        now: NOW,
        cache,
      });
    const first = await request();
    const scansOfFirst = scans;
    expect(scansOfFirst).toBeGreaterThan(0);
    const second = await request();
    expect(scans).toBe(scansOfFirst);
    expect(await second.json()).toEqual(await first.json());
    expect(cache.entries.size).toBe(1);
    // The page is cached under its own key.
    await get({ path: "/", cache });
    await get({ path: "/", cache });
    expect(cache.entries.size).toBe(2);
  });

  it("keys the cache by deployed version, so a deploy never serves the old page", async () => {
    await seed({ count: 5 });
    const cache = createFakeCache();
    const page = ({ version }: { version: string }) =>
      handleRequest({
        request: new Request("https://usage.checkstack.dev/"),
        env: { DB: db, CF_VERSION_METADATA: { id: version } },
        now: NOW,
        cache,
      });
    await page({ version: "v1" });
    await page({ version: "v1" });
    expect(cache.entries.size).toBe(1);
    await page({ version: "v2" });
    expect([...cache.entries.keys()]).toEqual([
      "https://usage.checkstack.dev/?v=v1",
      "https://usage.checkstack.dev/?v=v2",
    ]);
  });

  it("still answers when the cache throws", async () => {
    await seed({ count: 5 });
    const broken: CacheLike = {
      match: async () => {
        throw new Error("cache down");
      },
      put: async () => {
        throw new Error("cache down");
      },
    };
    expect((await get({ path: "/v1/stats", cache: broken })).status).toBe(200);
  });

  it("renders the stats page server-side without scripts", async () => {
    await seed({ count: 5 });
    const response = await get({ path: "/" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain("active installations");
    expect(html).toContain("https://enyineer.github.io/checkstack/user-guide/reference/usage-reporting/");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("http://");
  });
});

describe("snapshot schedule", () => {
  const minutes = (time: { hour: number; minute: number }) => time.hour * 60 + time.minute;

  it("runs after instances send the previous day's report", () => {
    expect(minutes(SNAPSHOT_TIME_UTC)).toBeGreaterThan(minutes(REPORT_SEND_TIME_UTC));
  });

  it("matches the cron in wrangler.toml", () => {
    const toml = readFileSync(path.join(import.meta.dir, "..", "wrangler.toml"), "utf8");
    const crons = /^crons\s*=\s*\[(.*)\]/m.exec(toml)?.[1];
    expect(crons?.trim()).toBe(`"${SNAPSHOT_TIME_UTC.minute} ${SNAPSHOT_TIME_UTC.hour} * * *"`);
  });
});

describe("scheduled", () => {
  it("snapshots yesterday and deletes reports older than 90 days", async () => {
    await post({ body: makeReport() });
    db.raw.exec(
      `INSERT INTO reports VALUES ('old', '2026-06-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z', 1, 'basic', '1', 'other', '{}')`,
    );
    await handleScheduled({ env: { DB: db }, now: NOW });
    const stat = db.raw
      .query("SELECT value FROM daily_stats WHERE day = '2026-12-08' AND metric = 'active_installations'")
      .get();
    expect(stat).toEqual({ value: 1 });
    expect(db.raw.query("SELECT count(*) AS n FROM reports").get()).toEqual({ n: 1 });
    // Running twice replaces rather than duplicates.
    await handleScheduled({ env: { DB: db }, now: NOW });
    expect(db.raw.query("SELECT count(*) AS n FROM daily_stats WHERE metric = 'active_installations'").get()).toEqual({ n: 1 });
  });

  /** The database with every statement that contains `fragment` failing. */
  const failingOn = (fragment: string) => ({
    ...db,
    prepare: (query: string) => {
      if (query.includes(fragment)) throw new Error("D1 unavailable");
      return db.prepare(query);
    },
  });

  it("deletes old reports although the snapshot fails", async () => {
    db.raw.exec(
      `INSERT INTO reports VALUES ('old', '2026-06-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z', 1, 'basic', '1', 'other', '{}')`,
    );
    const run = handleScheduled({ env: { DB: failingOn("SUM(length(payload))") }, now: NOW });
    await expect(run).rejects.toThrow("The daily run failed.");
    expect(db.raw.query("SELECT count(*) AS n FROM reports").get()).toEqual({ n: 0 });
  });

  it("takes the snapshot although retention fails", async () => {
    await post({ body: makeReport() });
    const run = handleScheduled({ env: { DB: failingOn("DELETE FROM reports") }, now: NOW });
    await expect(run).rejects.toThrow("The daily run failed.");
    expect(
      db.raw.query("SELECT value FROM daily_stats WHERE metric = 'active_installations'").get(),
    ).toEqual({ value: 1 });
  });
});
