import type { Env } from "./d1";
import { aggregateReports, ACTIVE_WINDOW_DAYS, type Stats } from "./aggregate";
import { renderStatsPage } from "./render";
import {
  aggregateInsights,
  INSIGHTS_ACTIVE_DAYS,
  renderPrometheus,
  timingSafeEqual,
} from "./insights";
import {
  loadDailySeries,
  isKnownInstallation,
  pruneOld,
  readReportsInWindow,
  refundRateSlot,
  saveDailyStats,
  takeRateSlot,
  upsertReport,
} from "./store";
import {
  MAX_BODY_BYTES,
  MAX_NEW_INSTALLATIONS_PER_DAY,
  MAX_REPORTS_PER_DAY,
  parseReportBody,
  utcDay,
} from "./validate";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When the daily snapshot cron fires (UTC). It MUST stay in step with
 * `wrangler.toml` (a test pins that) and run AFTER instances send their report
 * for the previous day (`REPORT_SEND_TIME_UTC`, 03:07), or the snapshot of
 * "yesterday" would be taken before most reports arrive.
 */
export const SNAPSHOT_TIME_UTC = { hour: 6, minute: 0 } as const;

/** How many days of the installation trend the public page shows. */
export const TREND_DAYS = 365;

/** How long the public stats are served from the edge cache. */
export const STATS_CACHE_SECONDS = 3600;

/** Counts new installations in `rate_limits`; installation ids are UUIDs. */
const NEW_INSTALLATIONS_SLOT = "new-installations";

/** The part of the Workers Cache API used for the public stats. */
export interface CacheLike {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
} as const;

function json({
  body,
  status = 200,
  headers = {},
}: {
  body: unknown;
  status?: number;
  headers?: Record<string, string>;
}): Response {
  return Response.json(body, {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...SECURITY_HEADERS,
      ...headers,
    },
  });
}

function fail({ status, error }: { status: number; error: string }): Response {
  return json({ body: { ok: false, error }, status });
}

/** Read at most `max` bytes of the body; null when it is larger. */
async function readBodyLimited({
  request,
  max,
}: {
  request: Request;
  max: number;
}): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** Aggregate the reports of the 30 days ending at `until`. */
export async function computeStats({
  env,
  until,
}: {
  env: Env;
  until: Date;
}): Promise<Stats> {
  const since = new Date(until.getTime() - ACTIVE_WINDOW_DAYS * DAY_MS);
  const rows = readReportsInWindow({
    db: env.DB,
    since: since.toISOString(),
    until: until.toISOString(),
  });
  return aggregateReports({ rows, generatedAt: until.toISOString() });
}

/**
 * Serve a public GET from the edge cache when possible, else compute it and
 * store it for an hour, so repeated requests never rescan D1. Cache failures
 * never break the response.
 */
async function cached({
  cache,
  url,
  version,
  render,
}: {
  cache: CacheLike | undefined;
  url: URL;
  /** The deployed Worker version; a new deploy starts with a fresh cache. */
  version: string | undefined;
  render: () => Promise<Response>;
}): Promise<Response> {
  const key = new Request(
    `${url.origin}${url.pathname}${version ? `?v=${encodeURIComponent(version)}` : ""}`,
  );
  try {
    const hit = await cache?.match(key);
    if (hit) return hit;
  } catch {
    // Fall through to a fresh render.
  }
  const response = await render();
  try {
    await cache?.put(key, response.clone());
  } catch {
    // Serving uncached is fine.
  }
  return response;
}

async function handleReport({
  request,
  env,
  now,
}: {
  request: Request;
  env: Env;
  now: Date;
}): Promise<Response> {
  // The only request header ever read.
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return fail({ status: 415, error: "Content-Type must be application/json." });
  }
  const text = await readBodyLimited({ request, max: MAX_BODY_BYTES });
  if (text === null) {
    return fail({
      status: 413,
      error: `Body exceeds ${MAX_BODY_BYTES} bytes.`,
    });
  }
  const parsed = parseReportBody({ text, now });
  if (!parsed.ok) return fail({ status: 400, error: parsed.error });

  const { installationId } = parsed.report;
  const day = utcDay({ date: now });
  const taken: string[] = [];
  const takeSlot = async ({ id, limit }: { id: string; limit: number }) => {
    const ok = await takeRateSlot({ db: env.DB, installationId: id, day, limit });
    if (ok) taken.push(id);
    return ok;
  };
  const refundSlots = async () => {
    try {
      for (const id of taken) {
        await refundRateSlot({ db: env.DB, installationId: id, day });
      }
    } catch {
      // The slot stays used; the failure response is what matters.
    }
  };
  if (!(await takeSlot({ id: installationId, limit: MAX_REPORTS_PER_DAY }))) {
    return fail({
      status: 429,
      error: `At most ${MAX_REPORTS_PER_DAY} reports per installation per day.`,
    });
  }
  try {
    if (
      !(await isKnownInstallation({ db: env.DB, installationId })) &&
      !(await takeSlot({
        id: NEW_INSTALLATIONS_SLOT,
        limit: MAX_NEW_INSTALLATIONS_PER_DAY,
      }))
    ) {
      await refundSlots();
      return fail({
        status: 429,
        error: "Too many new installations today; try again tomorrow.",
      });
    }
    await upsertReport({
      db: env.DB,
      report: parsed.report,
      periodStart: parsed.periodStart,
      receivedAt: now.toISOString(),
    });
  } catch {
    await refundSlots();
    return fail({ status: 500, error: "Could not store the report; try again." });
  }
  return json({ body: { ok: true }, status: 202 });
}

/**
 * The private, detailed metrics for the maintainers' own Checkstack instance.
 * The Authorization header is read here and nowhere else; without a configured
 * token the endpoint does not exist.
 */
async function handleMetrics({
  request,
  env,
  now,
}: {
  request: Request;
  env: Env;
  now: Date;
}): Promise<Response> {
  const expected = env.INSIGHTS_TOKEN?.trim();
  if (!expected) return fail({ status: 404, error: "Not found." });
  const header = request.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  if (!given || !timingSafeEqual({ a: given, b: expected })) {
    return new Response("Unauthorized.\n", {
      status: 401,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
        "www-authenticate": 'Bearer realm="checkstack-usage"',
        ...SECURITY_HEADERS,
      },
    });
  }
  const rows = readReportsInWindow({
    db: env.DB,
    since: new Date(now.getTime() - INSIGHTS_ACTIVE_DAYS * DAY_MS).toISOString(),
    until: now.toISOString(),
  });
  return new Response(renderPrometheus({ families: await aggregateInsights({ rows, until: now }) }), {
    headers: {
      "content-type": "text/plain; version=0.0.4; charset=utf-8",
      "cache-control": "no-store",
      ...SECURITY_HEADERS,
    },
  });
}

/** The `fetch` handler. `now` is injectable for tests. */
export async function handleRequest({
  request,
  env,
  now = new Date(),
  cache,
}: {
  request: Request;
  env: Env;
  now?: Date;
  /** The edge cache for the public stats (`caches.default` in the Worker). */
  cache?: CacheLike;
}): Promise<Response> {
  const { pathname } = new URL(request.url);
  const method = request.method;

  if (method === "POST" && pathname === "/v1/report") {
    return handleReport({ request, env, now });
  }
  if (method === "GET" && pathname === "/v1/metrics") {
    return handleMetrics({ request, env, now });
  }
  if (method === "GET" && pathname === "/v1/stats") {
    return cached({
      cache,
      url: new URL(request.url),
      version: env.CF_VERSION_METADATA?.id,
      render: async () =>
        json({
          body: await computeStats({ env, until: now }),
          headers: {
            "cache-control": `public, max-age=${STATS_CACHE_SECONDS}`,
            "access-control-allow-origin": "*",
          },
        }),
    });
  }
  if (method === "GET" && pathname === "/") {
    return cached({
      cache,
      url: new URL(request.url),
      version: env.CF_VERSION_METADATA?.id,
      render: async () =>
        new Response(
          renderStatsPage({
            stats: await computeStats({ env, until: now }),
            trend: await loadDailySeries({
              db: env.DB,
              metric: "active_installations",
              key: "total",
              since: utcDay({ date: new Date(now.getTime() - TREND_DAYS * DAY_MS) }),
            }),
          }),
          {
            headers: {
              "content-type": "text/html; charset=utf-8",
              "cache-control": `public, max-age=${STATS_CACHE_SECONDS}`,
              ...SECURITY_HEADERS,
            },
          },
        ),
    });
  }
  return fail({ status: 404, error: "Not found." });
}

/**
 * The daily cron: apply retention and snapshot yesterday's aggregates. Neither
 * waits for the success of the other, so a failing snapshot never keeps reports
 * past their retention. It runs at `SNAPSHOT_TIME_UTC`, after instances have
 * sent the report for the day that just ended, so "yesterday" is complete.
 */
export async function handleScheduled({
  env,
  now,
}: {
  env: Env;
  now: Date;
}): Promise<void> {
  const todayStart = new Date(`${utcDay({ date: now })}T00:00:00.000Z`);
  const yesterday = utcDay({ date: new Date(todayStart.getTime() - DAY_MS) });
  const [retention, snapshot] = await Promise.allSettled([
    pruneOld({ db: env.DB, now }),
    computeStats({ env, until: todayStart }).then((stats) =>
      saveDailyStats({ db: env.DB, day: yesterday, stats }),
    ),
  ]);
  const errors = [retention, snapshot].flatMap((result) =>
    result.status === "rejected" ? [result.reason] : [],
  );
  // The run shows as failed; one failure must not hide the other.
  if (errors.length > 0) throw new AggregateError(errors, "The daily run failed.");
}
