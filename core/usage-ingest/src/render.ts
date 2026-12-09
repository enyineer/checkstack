import type { BreakdownEntry, Stats, TotalEntry } from "./aggregate";

export const DOCS_URL =
  "https://enyineer.github.io/checkstack/user-guide/reference/usage-reporting/";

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

function breakdownTable({
  title,
  entries,
}: {
  title: string;
  entries: BreakdownEntry[];
}): string {
  if (entries.length === 0) return "";
  const rows = entries
    .map(
      (entry) =>
        `<tr><td>${escapeHtml({ value: entry.key })}</td><td class="n">${entry.installations}</td></tr>`,
    )
    .join("");
  return `<section><h2>${escapeHtml({ value: title })}</h2><table><thead><tr><th>Value</th><th class="n">Installations</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

function totalsTable({
  title,
  entries,
}: {
  title: string;
  entries: TotalEntry[];
}): string {
  if (entries.length === 0) return "";
  const rows = entries
    .map(
      (entry) =>
        `<tr><td>${escapeHtml({ value: entry.key })}</td><td class="n">${entry.total}</td><td class="n">${entry.installations}</td></tr>`,
    )
    .join("");
  return `<section><h2>${escapeHtml({ value: title })}</h2><table><thead><tr><th>Id</th><th class="n">Total</th><th class="n">Installations</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

/** The public stats page: static HTML, inline CSS, no scripts, no requests. */
export function renderStatsPage({ stats }: { stats: Stats }): string {
  const sizeSections = Object.entries(stats.sizes)
    .map(([key, entries]) =>
      breakdownTable({ title: `Size: ${key}`, entries }),
    )
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Checkstack usage statistics</title>
<style>
:root{color-scheme:light dark;font-family:system-ui,sans-serif;line-height:1.5}
body{max-width:46rem;margin:2rem auto;padding:0 1rem}
h1{font-size:1.5rem}h2{font-size:1.1rem;margin-top:2rem}
table{border-collapse:collapse;width:100%}
th,td{text-align:left;padding:.25rem .5rem;border-bottom:1px solid #8885}
.n{text-align:right;font-variant-numeric:tabular-nums}
.big{font-size:2.5rem;font-weight:600}
</style>
</head>
<body>
<h1>Checkstack usage statistics</h1>
<p>Checkstack installations can opt in to send an anonymous usage report once a day. It contains a random installation id, the version, how it is deployed, bucketed sizes and feature counters, and nothing that identifies a person or an organization. It is opt-in, anonymous and never sold or shared. This page shows aggregates only; any value seen by fewer than 5 installations is folded into "other". Read exactly what is collected in the <a href="${DOCS_URL}">usage reporting documentation</a>.</p>
<p><span class="big">${stats.activeInstallations}</span><br>active installations (reported in the last ${stats.windowDays} days)</p>
${breakdownTable({ title: "Versions", entries: stats.versions })}
${breakdownTable({ title: "Deployment", entries: stats.deployments })}
${breakdownTable({ title: "Reporting level", entries: stats.levels })}
${breakdownTable({ title: "Built-in plugins in use", entries: stats.plugins })}
${sizeSections}
${totalsTable({ title: "Top features", entries: stats.features })}
${totalsTable({ title: "Top pages", entries: stats.routes })}
<p><small>Generated ${escapeHtml({ value: stats.generatedAt })}. The same data as JSON: <a href="/v1/stats">/v1/stats</a>.</small></p>
</body>
</html>
`;
}
