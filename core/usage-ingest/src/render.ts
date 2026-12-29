import { SIZE_BUCKETS } from "@checkstack/usage-reporting-common/report";
import {
  type BreakdownEntry,
  type Stats,
  type TotalEntry,
} from "./aggregate";
import { K_ANONYMITY_THRESHOLD, OTHER_KEY } from "./tally";
import { APP_DOC_SLUGS, docsUrl } from "@checkstack/common/docs-links";
import type { DailyPoint } from "./store";

export const DOCS_URL = docsUrl({ slug: APP_DOC_SLUGS.usageReporting });
export const SCHEMA_URL =
  "https://github.com/enyineer/checkstack/blob/main/core/usage-reporting-common/src/report.ts";
export const SOURCE_URL =
  "https://github.com/enyineer/checkstack/tree/main/core/usage-ingest";

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml({ value }: { value: string }): string {
  return value.replaceAll(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

function label({ key }: { key: string }): string {
  return key === OTHER_KEY ? `<span class="muted">other</span>` : escapeHtml({ value: key });
}

function percent({ part, whole }: { part: number; whole: number }): number {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;
}

/** Horizontal bars, one per entry, scaled to the largest value. */
function barList({
  entries,
  total,
  unit,
}: {
  entries: Array<{ key: string; value: number; note?: string }>;
  total: number;
  unit: string;
}): string {
  const max = Math.max(1, ...entries.map((entry) => entry.value));
  const rows = entries
    .map((entry) => {
      const share = total > 0 ? ` <span class="muted">${percent({ part: entry.value, whole: total })}%</span>` : "";
      const note = entry.note ? ` <span class="muted">${escapeHtml({ value: entry.note })}</span>` : "";
      return `<li><div class="bar-label"><span>${label({ key: entry.key })}</span><span class="num">${entry.value}${share}${note}</span></div><div class="track" aria-hidden="true"><div class="fill" style="width:${percent({ part: entry.value, whole: max })}%"></div></div></li>`;
    })
    .join("");
  return `<ul class="bars" aria-label="${escapeHtml({ value: unit })}">${rows}</ul>`;
}

function card({
  title,
  description,
  body,
  wide = false,
}: {
  title: string;
  description?: string;
  body: string;
  wide?: boolean;
}): string {
  const text = description ? `<p class="muted small">${escapeHtml({ value: description })}</p>` : "";
  return `<section class="card${wide ? " wide" : ""}"><h2>${escapeHtml({ value: title })}</h2>${text}${body}</section>`;
}

function breakdownCard({
  title,
  description,
  entries,
  total,
}: {
  title: string;
  description?: string;
  entries: BreakdownEntry[];
  total: number;
}): string {
  if (entries.length === 0) return "";
  return card({
    title,
    description,
    body: barList({
      entries: entries.map((entry) => ({ key: entry.key, value: entry.installations })),
      total,
      unit: "installations",
    }),
  });
}

function totalsCard({
  title,
  description,
  entries,
}: {
  title: string;
  description: string;
  entries: TotalEntry[];
}): string {
  if (entries.length === 0) return "";
  return card({
    title,
    description,
    body: barList({
      entries: entries.map((entry) => ({
        key: entry.key,
        value: entry.installations,
        note: `${entry.total} total`,
      })),
      total: 0,
      unit: "installations",
    }),
  });
}

const BUCKET_ORDER = new Map<string, number>(SIZE_BUCKETS.map((bucket, index) => [bucket, index]));

/** One stacked bar per size key, buckets in their natural order. */
function sizesCard({ sizes }: { sizes: Stats["sizes"] }): string {
  const keys = Object.keys(sizes);
  if (keys.length === 0) return "";
  const rows = keys
    .map((key) => {
      const entries = (sizes[key] ?? []).toSorted(
        (a, b) => (BUCKET_ORDER.get(a.key) ?? 99) - (BUCKET_ORDER.get(b.key) ?? 99),
      );
      const total = entries.reduce((sum, entry) => sum + entry.installations, 0);
      const segments = entries
        .map((entry, index) => {
          const width = percent({ part: entry.installations, whole: total });
          return `<span class="seg s${index % 6}" style="width:${width}%" title="${escapeHtml({ value: `${entry.key}: ${entry.installations}` })}"></span>`;
        })
        .join("");
      const legend = entries
        .map((entry, index) => `<span><i class="dot s${index % 6}"></i>${label({ key: entry.key })} <span class="muted">${entry.installations}</span></span>`)
        .join("");
      return `<li><div class="bar-label"><span>${label({ key })}</span><span class="num muted">${total}</span></div><div class="stack" aria-hidden="true">${segments}</div><div class="legend">${legend}</div></li>`;
    })
    .join("");
  return card({
    title: "Sizes",
    description: "How large installations are, as ranges. Exact counts are never sent.",
    body: `<ul class="bars">${rows}</ul>`,
    wide: true,
  });
}

const CHART = { width: 720, height: 200, left: 36, right: 8, top: 12, bottom: 24 } as const;

/** The active-installation trend as an inline SVG line. */
export function trendChart({ points }: { points: DailyPoint[] }): string {
  if (points.length < 2) {
    return `<p class="muted">The trend starts once the daily snapshot has run on two days.</p>`;
  }
  const max = Math.max(1, ...points.map((point) => point.value));
  const innerWidth = CHART.width - CHART.left - CHART.right;
  const innerHeight = CHART.height - CHART.top - CHART.bottom;
  const x = (index: number) => CHART.left + (index / (points.length - 1)) * innerWidth;
  const y = (value: number) => CHART.top + innerHeight - (value / max) * innerHeight;
  const line = points.map((point, index) => `${x(index).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ");
  const area = `${CHART.left},${CHART.top + innerHeight} ${line} ${x(points.length - 1).toFixed(1)},${CHART.top + innerHeight}`;
  const first = points[0];
  const last = points.at(-1);
  const gridValues = [0, Math.round(max / 2), max];
  const grid = gridValues
    .map(
      (value) =>
        `<line x1="${CHART.left}" x2="${CHART.width - CHART.right}" y1="${y(value).toFixed(1)}" y2="${y(value).toFixed(1)}" class="grid"/><text x="${CHART.left - 6}" y="${(y(value) + 4).toFixed(1)}" text-anchor="end" class="axis">${value}</text>`,
    )
    .join("");
  return `<svg viewBox="0 0 ${CHART.width} ${CHART.height}" role="img" aria-label="Active installations from ${escapeHtml({ value: first?.day ?? "" })} to ${escapeHtml({ value: last?.day ?? "" })}" class="chart">${grid}<polygon points="${area}" class="area"/><polyline points="${line}" class="line"/><text x="${CHART.left}" y="${CHART.height - 6}" class="axis">${escapeHtml({ value: first?.day ?? "" })}</text><text x="${CHART.width - CHART.right}" y="${CHART.height - 6}" text-anchor="end" class="axis">${escapeHtml({ value: last?.day ?? "" })}</text></svg>`;
}

const STYLE = `
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#fff;--text:#14171c;--muted:#5f6670;--line:#e2e5ea;--accent:#2563eb;--accent-soft:#dbe6fd;
--s0:#2563eb;--s1:#0d9488;--s2:#d97706;--s3:#7c3aed;--s4:#db2777;--s5:#64748b;
font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.5}
@media (prefers-color-scheme:dark){:root{--bg:#0e1116;--card:#161a21;--text:#e6e8eb;--muted:#9aa3ae;--line:#272d36;--accent:#60a5fa;--accent-soft:#1e3a5f;
--s0:#60a5fa;--s1:#2dd4bf;--s2:#fbbf24;--s3:#a78bfa;--s4:#f472b6;--s5:#94a3b8}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text)}
main{max-width:64rem;margin:0 auto;padding:2.5rem 1.25rem 4rem}
h1{font-size:1.75rem;margin:0 0 .5rem}h2{font-size:1rem;margin:0 0 .25rem}
a{color:var(--accent)}
.muted{color:var(--muted)}.small{font-size:.85rem;margin:0 0 .75rem}
.lead{max-width:42rem;margin:0 0 2rem}
.hero{display:flex;flex-wrap:wrap;gap:1rem;margin-bottom:1rem}
.stat{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:1rem 1.25rem;min-width:11rem}
.stat b{display:block;font-size:2.25rem;line-height:1.1;font-variant-numeric:tabular-nums}
.grid-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(19rem,1fr));gap:1rem}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:1.25rem}
.card.wide{grid-column:1/-1}
.bars{list-style:none;margin:0;padding:0;display:grid;gap:.6rem}
.bar-label{display:flex;justify-content:space-between;gap:1rem;font-size:.9rem}
.bar-label>span:first-child{overflow-wrap:anywhere}
.num{font-variant-numeric:tabular-nums;white-space:nowrap}
.track{height:.5rem;background:var(--accent-soft);border-radius:999px;margin-top:.2rem;overflow:hidden}
.fill{height:100%;background:var(--accent);border-radius:999px}
.stack{display:flex;height:.75rem;border-radius:4px;overflow:hidden;margin-top:.2rem;background:var(--line)}
.seg{height:100%}
.legend{display:flex;flex-wrap:wrap;gap:.25rem .9rem;font-size:.8rem;margin-top:.3rem}
.dot{display:inline-block;width:.6rem;height:.6rem;border-radius:2px;margin-right:.3rem;vertical-align:baseline}
.s0{background:var(--s0)}.s1{background:var(--s1)}.s2{background:var(--s2)}.s3{background:var(--s3)}.s4{background:var(--s4)}.s5{background:var(--s5)}
.chart{width:100%;height:auto;display:block}
.chart .grid{stroke:var(--line);stroke-width:1}
.chart .axis{fill:var(--muted);font-size:11px}
.chart .line{fill:none;stroke:var(--accent);stroke-width:2;stroke-linejoin:round}
.chart .area{fill:var(--accent-soft);opacity:.7}
.empty{background:var(--card);border:1px dashed var(--line);border-radius:12px;padding:1.25rem;margin-bottom:1rem}
.levels{margin:.5rem 0 0;padding-left:1.1rem}.levels li{margin-bottom:.35rem}
footer{margin-top:2rem;font-size:.85rem}
`;

/** The public stats page: static HTML, inline CSS and SVG, no scripts, no requests. */
export function renderStatsPage({
  stats,
  trend = [],
}: {
  stats: Stats;
  trend?: DailyPoint[];
}): string {
  const total = stats.activeInstallations;
  const empty =
    total === 0
      ? `<div class="empty"><strong>No reports yet.</strong> <span class="muted">Numbers appear here once installations that opted in have sent their first daily report.</span></div>`
      : "";
  const levelCount = (level: string) => stats.levels.find((entry) => entry.key === level)?.installations ?? 0;
  const generated = escapeHtml({ value: stats.generatedAt.replace("T", " ").slice(0, 16) });

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Aggregate, anonymous statistics from Checkstack installations that opted in to usage reporting.">
<title>Checkstack usage statistics</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>Checkstack usage statistics</h1>
<p class="lead">Checkstack installations can opt in to send an anonymous usage report once a day. This page publishes everything we learn from them, as aggregates. Any value seen by fewer than ${K_ANONYMITY_THRESHOLD} installations is folded into "other", so no single installation can be picked out.</p>
${empty}
<div class="hero">
<div class="stat"><b>${total}</b><span class="muted">active installations, last ${stats.windowDays} days</span></div>
<div class="stat"><b>${stats.versions.length}</b><span class="muted">versions in use</span></div>
<div class="stat"><b>${percent({ part: levelCount("usage") + levelCount("errors"), whole: total })}%</b><span class="muted">share feature usage</span></div>
</div>
<div class="grid-cards">
${card({ title: "Active installations over time", description: `Each point counts the installations that reported in the ${stats.windowDays} days before that day.`, body: trendChart({ points: trend }), wide: true })}
${breakdownCard({ title: "Versions", entries: stats.versions, total })}
${breakdownCard({ title: "Deployment", entries: stats.deployments, total })}
${breakdownCard({ title: "Reporting level", description: "What each installation chose to share.", entries: stats.levels, total })}
${breakdownCard({ title: "Built-in plugins in use", entries: stats.plugins, total })}
${totalsCard({ title: "Top features", description: `Installations using a feature in the last ${stats.windowDays} days, and how often it was used.`, entries: stats.features })}
${totalsCard({ title: "Top pages", description: `Installations that opened a page in the last ${stats.windowDays} days, and the total views.`, entries: stats.routes })}
${sizesCard({ sizes: stats.sizes })}
<section class="card wide">
<h2>What is collected</h2>
<p class="muted small">Nothing is sent until an administrator chooses a level, and it can be turned off at any time.</p>
<ul class="levels">
<li><strong>basic:</strong> a random installation id, the Checkstack version, how it is deployed, the runtime, the cache and queue backends, the built-in plugins in use, and size ranges.</li>
<li><strong>usage:</strong> basic, plus counters for which features are used and which pages are visited, by page id only.</li>
<li><strong>errors:</strong> usage, plus error fingerprints: the error class, the plugin and a hash of the code location.</li>
</ul>
<p>Never collected: user ids, emails, names, free text, URLs, hostnames, IP addresses, entity names, configuration values, secrets, messages or stack traces. Error fingerprints are not published here. Raw reports are deleted after 90 days.</p>
<p><a href="${DOCS_URL}">Usage reporting documentation</a> · <a href="${SCHEMA_URL}">Report schema</a> · <a href="${SOURCE_URL}">Source of this service</a> · <a href="/v1/stats">This data as JSON</a></p>
</section>
</div>
<footer class="muted">Updated ${generated} UTC. Refreshed at most once an hour.</footer>
</main>
</body>
</html>
`;
}
