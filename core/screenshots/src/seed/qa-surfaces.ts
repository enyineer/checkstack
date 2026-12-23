import type { CheckstackClient } from "@checkstack/sdk";
import pg from "pg";
import { BASE_URL } from "../config.ts";
import { LIVE_SYSTEM } from "./qa-live.ts";

/**
 * Pages the last visual review needs with specific data: a dashboard whose
 * charts have 2, 5 and 14 series, and a public status page with its own logo
 * and color. Both are created once.
 */

export const SERIES_DASHBOARD = "Requests by region";
export const BRAND_PAGE_SLUG = "acme-shop";
/** Not reachable: the capture answers it with a drawn logo (see `qa-flows.ts`). */
export const BRAND_LOGO_URL = "https://assets.acme.dev/shop-logo.svg";

const REGIONS = [
  "eu-central-1", "eu-west-1", "eu-west-3", "eu-north-1", "us-east-1", "us-east-2", "us-west-2",
  "ca-central-1", "sa-east-1", "ap-southeast-1", "ap-southeast-2", "ap-northeast-1", "ap-south-1", "af-south-1",
] as const;

const METRICS: { name: string; label: string; values: readonly string[]; unit: string; base: number }[] = [
  { name: "checkout_sessions", label: "device", values: ["desktop", "phone"], unit: "sessions", base: 240 },
  { name: "queue_wait", label: "queue", values: ["orders", "payments", "emails", "invoices", "search-index"], unit: "ms", base: 60 },
  { name: "requests_by_region", label: "region", values: REGIONS, unit: "req/s", base: 90 },
];

const HOUR = 3_600_000;

/** Five-minute points of the last day, a daily wave per series with its own size and offset. */
export function seriesPoints({ now }: { now: number }): string[] {
  const out: string[] = [];
  for (const metric of METRICS) {
    for (const [index, value] of metric.values.entries()) {
      const size = metric.base * (1.6 - index / metric.values.length);
      for (let at = now - 23.5 * HOUR; at <= now; at += HOUR / 12) {
        const hour = (at / HOUR) % 24;
        const wave = 0.7 + 0.3 * Math.sin(((hour + index * 1.7) / 24) * Math.PI * 2) + 0.05 * Math.sin(at / 700_000 + index);
        out.push(JSON.stringify({ name: metric.name, type: "gauge", value: Math.round(size * wave * 100) / 100, unit: metric.unit, labels: { [metric.label]: value }, ts: new Date(at).toISOString() }));
      }
    }
  }
  return out;
}

export async function ensureSeriesDashboard({ client }: { client: CheckstackClient }): Promise<void> {
  const { dashboards } = await client.dashboards.listDashboards({});
  if (dashboards.some((d) => d.title === SERIES_DASHBOARD)) return;
  const { systems } = await client.catalog.listSystems();
  const system = systems.find((s) => s.name === LIVE_SYSTEM);
  if (!system) throw new Error(`System ${LIVE_SYSTEM} is missing`);
  const stream = await client.metricstream.createStream({ name: "Storefront metrics", description: "Sessions, queue waits and requests per region." });
  const source = await client.telemetry.createSource({ sourceTypeId: "metricstream.push", name: "Storefront (metrics push)", config: {}, bindings: [{ signal: "metrics", streamId: stream.id }], enabled: true });
  if (!source.push) throw new Error("The metrics source has no push token");
  await client.metricstream.setSystemLinks({ streamId: stream.id, systemIds: [system.id] });
  const points = seriesPoints({ now: Date.now() });
  for (let i = 0; i < points.length; i += 500) {
    const res = await fetch(`${BASE_URL}/api/metricstream/ingest`, {
      method: "POST",
      headers: { authorization: `Bearer ${source.push.token}`, "content-type": "application/x-ndjson" },
      body: points.slice(i, i + 500).join("\n"),
    });
    if (!res.ok) throw new Error(`Metric ingest answered ${res.status}`);
  }
  const panel = ({ id, title, metric, style, stacked, x, y, w }: { id: string; title: string; metric: (typeof METRICS)[number]; style: "line" | "area" | "bars"; stacked?: boolean; x: number; y: number; w: number }) => ({
    id,
    type: "dashboards.timeseries",
    title,
    gridPos: { x, y, w, h: 10 },
    queries: [{ refId: "A", dataSourceId: "metricstream.metric", systemId: system.id, query: { streamId: stream.id, metricName: metric.name, labelFilters: [], aggregation: "avg", groupBy: metric.label }, hidden: false }],
    options: { style, unit: metric.unit === "ms" ? "ms" : "", ...(stacked ? { stacked: true } : {}) },
  });
  const [two, five, fourteen] = METRICS;
  if (!two || !five || !fourteen) return;
  await client.dashboards.createDashboard({
    title: SERIES_DASHBOARD,
    description: "Charts with two, five and fourteen series.",
    tags: ["storefront"],
    visibility: "authenticated",
    visibleRoleIds: [],
    panels: [
      panel({ id: "two", title: "Sessions by device", metric: two, style: "line", x: 0, y: 0, w: 12 }),
      panel({ id: "five", title: "Queue wait", metric: five, style: "line", x: 12, y: 0, w: 12 }),
      panel({ id: "fourteen", title: "Requests by region", metric: fourteen, style: "line", x: 0, y: 10, w: 12 }),
      panel({ id: "fourteen-area", title: "Requests by region, stacked", metric: fourteen, style: "area", stacked: true, x: 12, y: 10, w: 12 }),
      panel({ id: "five-bars", title: "Queue wait, bars", metric: five, style: "bars", x: 0, y: 20, w: 12 }),
      panel({ id: "fourteen-bars", title: "Requests by region, stacked bars", metric: fourteen, style: "bars", stacked: true, x: 12, y: 20, w: 12 }),
    ],
    settings: { timeRange: { from: "now-24h", to: "now" }, refreshSeconds: 0 },
  } as never);
}

export async function ensureBrandPage({ client }: { client: CheckstackClient }): Promise<void> {
  const { pages } = await client.statuspage.listStatusPages();
  if (pages.some((p) => p.slug === BRAND_PAGE_SLUG)) return;
  const source = pages.find((p) => p.slug === "acme");
  if (!source) throw new Error("The main status page is missing");
  const full = await client.statuspage.getStatusPage({ id: source.id });
  const page = await client.statuspage.createStatusPage({ title: "Acme Shop status", slug: BRAND_PAGE_SLUG });
  await client.statuspage.updateStatusPage({
    id: page.id,
    visibility: "public",
    emailSubscriptionsEnabled: true,
    theme: { mode: "auto", brandColorHsl: "340 82% 40%", logoUrl: BRAND_LOGO_URL },
    draftLayout: (full?.draftLayout ?? []).map((widget) => ({ ...widget, id: crypto.randomUUID() })),
  } as never);
  await client.statuspage.publishStatusPage({ id: page.id });
}

/** Two maintenances of a system the public page shows: one running, one planned. */
export const PUBLIC_MAINTENANCES = { running: "Payment provider switch", planned: "Checkout database move" } as const;

export async function ensurePublicMaintenances({ client }: { client: CheckstackClient }): Promise<void> {
  const { items } = await client.maintenance.listMaintenances({ limit: 100, offset: 0 } as never);
  if (items.some((m) => m.title === PUBLIC_MAINTENANCES.running)) return;
  const { systems } = await client.catalog.listSystems();
  const checkout = systems.find((s) => s.name === "checkout-api");
  if (!checkout) throw new Error("The system checkout-api is missing");
  const hour = 3_600_000;
  const window = ({ from, to }: { from: number; to: number }) => ({ startAt: new Date(Date.now() + from * hour), endAt: new Date(Date.now() + to * hour), systemIds: [checkout.id] });
  const running = await client.maintenance.createMaintenance({ title: PUBLIC_MAINTENANCES.running, description: "We move card payments to a new provider. You can still order; paying by card can take a little longer.", ...window({ from: -2, to: 10 }) });
  await client.maintenance.addUpdate({ maintenanceId: running.id, message: "We have started. Card payments still work.", statusChange: "in_progress" });
  await client.maintenance.addUpdate({ maintenanceId: running.id, message: "Half of all card payments now run through the new provider." });
  await client.maintenance.createMaintenance({ title: PUBLIC_MAINTENANCES.planned, description: "The shop is read-only for about 20 minutes: you can look at products, but not order.", ...window({ from: 48, to: 50 }) });
}

/** Subscriber links in the three states a mail can leave them in. */
export const LINK_TOKENS = { verify: "qa-verify-open", used: "qa-verify-used", unsubscribe: "qa-unsubscribe-open", unknown: "qa-no-such-link" } as const;

/** Put the two open links back: opening one uses it up. */
export async function resetSubscriberLinks({ databaseUrl, slug }: { databaseUrl: string; slug: string }): Promise<void> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    await pool.query(`delete from plugin_statuspage.status_page_subscribers where email like 'qa-link-%'`);
    await pool.query(
      `insert into plugin_statuspage.status_page_subscribers (id, status_page_id, email, verification_token, verified, unsubscribe_token)
       select gen_random_uuid()::text, id, 'qa-link-new@example.com', $2, false, 'qa-unsubscribe-new' from plugin_statuspage.status_pages where slug = $1
       union all
       select gen_random_uuid()::text, id, 'qa-link-old@example.com', null, true, $3 from plugin_statuspage.status_pages where slug = $1`,
      [slug, LINK_TOKENS.verify, LINK_TOKENS.unsubscribe],
    );
  } finally {
    await pool.end();
  }
}
