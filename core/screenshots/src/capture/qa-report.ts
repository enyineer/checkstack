import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Glob } from "bun";
import { z } from "zod";
import { REPO_ROOT } from "../config.ts";
import { AREAS, type AreaLetter } from "./qa-areas.ts";
import { QA_OUT_DIR, type ShotRecord } from "./qa-shoot.ts";

/**
 * Coverage report, ISSUES.json and MANIFEST.md of the QA set.
 *
 * Routes are derived from the frontend plugins (`scripts/qa-route-inventory.ts`
 * registers every plugin the way the shell does) and a route with no shot FAILS
 * the set. Dialog-like components (Dialog, Sheet, ConfirmationModal,
 * DangerZone, menus, popovers) are derived by scanning the frontend sources and
 * reported as covered / not covered; a component counts as covered when a shot
 * declares it (`covers`) or when its visible strings show up in an overlay that
 * a shot captured.
 */

const inventorySchema = z.object({
  plugins: z.number(),
  routes: z.array(
    z.object({
      id: z.string(),
      path: z.string(),
      pluginId: z.string(),
      chrome: z.string(),
      legacy: z.array(z.string()),
      loader: z.string().optional(),
    }),
  ),
  shell: z.array(z.object({ id: z.string(), path: z.string() })),
  redirects: z.array(z.object({ path: z.string() })),
  settings: z.array(
    z.object({ pageId: z.string(), pluginId: z.string(), sections: z.array(z.string()) }),
  ),
  systemTabs: z.array(z.string()),
});
export type Inventory = z.infer<typeof inventorySchema>;

export async function loadInventory(): Promise<Inventory> {
  const out = path.join(QA_OUT_DIR, "route-inventory.json");
  await mkdir(QA_OUT_DIR, { recursive: true });
  const proc = Bun.spawn({
    cmd: ["bun", "run", "scripts/qa-route-inventory.ts", "--out", out],
    cwd: REPO_ROOT,
    stdout: "ignore",
    stderr: "inherit",
  });
  if ((await proc.exited) !== 0) throw new Error("route inventory failed");
  return inventorySchema.parse(JSON.parse(await readFile(out, "utf8")));
}

function pathOf(url: string): string {
  let p = url.split(/[?#]/)[0] ?? "/";
  while (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
  return p || "/";
}

const segs = (p: string): string[] => p.split("/").filter(Boolean);
const isParam = (s: string): boolean => s.startsWith(":");

/** Pattern match; returns the number of literal segments or -1. */
function matchScore({ pattern, concrete }: { pattern: string; concrete: string }): number {
  const a = segs(pattern);
  const b = segs(concrete);
  if (a.length !== b.length) return -1;
  let score = 0;
  for (const [i, seg] of a.entries()) {
    if (isParam(seg)) continue;
    if (seg !== b[i]) return -1;
    score++;
  }
  return score;
}

/** The registered route a concrete path renders, by the most literal match. */
export function bestRoute({ concrete, patterns }: { concrete: string; patterns: readonly string[] }): string | undefined {
  let best: { p: string; score: number } | undefined;
  for (const p of patterns) {
    const score = matchScore({ pattern: p, concrete: pathOf(concrete) });
    if (score >= 0 && (!best || score > best.score)) best = { p, score };
  }
  return best?.p;
}

export interface RouteRow {
  pattern: string;
  pluginId: string;
  source: string;
  shots: string[];
  covered: boolean;
  missingParts: string[];
}

export function sourceOf({ pluginId, loader }: { pluginId: string; loader?: string }): string {
  const dirs = [`core/${pluginId}-frontend/src`, `plugins/${pluginId}-frontend/src`, "core/frontend/src"];
  const base = dirs.find((d) => existsSync(path.join(REPO_ROOT, d))) ?? dirs[0]!;
  if (!loader) return `${base}/index.tsx`;
  const rel = path.join(base, loader);
  for (const ext of [".tsx", ".ts", "/index.tsx", "/index.ts"]) {
    if (existsSync(path.join(REPO_ROOT, rel + ext))) return rel + ext;
  }
  return `${base}/index.tsx`;
}

/**
 * Parts that cannot be shot on the seeded demo instance, with the reason. They stay
 * visible in COVERAGE.md; everything NOT listed here fails the QA set when missing.
 */
/**
 * Dialog-like components that were PROVEN not reachable from the app (dead code), with the
 * evidence. Keyed by repo-relative file path. Everything else uncovered fails the QA set.
 */
export const KNOWN_UNREACHABLE_DIALOGS: ReadonlyMap<string, string> = new Map<string, string>();

export const KNOWN_GAPS: ReadonlyMap<string, string> = new Map<string, string>();

export function routeCoverage({ inventory, records }: { inventory: Inventory; records: readonly ShotRecord[] }): RouteRow[] {
  const patterns = [...inventory.routes.map((r) => r.path), ...inventory.shell.map((r) => r.path).filter((p) => p !== "*")];
  const hits = new Map<string, Set<string>>();
  const concretePaths = new Map<string, Set<string>>();
  const allPaths = new Set(records.map((r) => pathOf(r.route)));
  for (const r of records) {
    if (r.kind === "state" && /not-found|notfound/.test(r.name)) continue;
    const route = bestRoute({ concrete: r.route, patterns });
    if (!route) continue;
    (hits.get(route) ?? hits.set(route, new Set()).get(route)!).add(r.file);
    (concretePaths.get(route) ?? concretePaths.set(route, new Set()).get(route)!).add(pathOf(r.route));
  }
  // `/settings` itself only redirects (to the profile page): the shot is requested by name.
  const rootShots = records.filter((r) => r.name === "settings-root").map((r) => r.file);
  if (rootShots.length > 0) hits.set("/settings", new Set(rootShots));
  const rows: RouteRow[] = [];
  for (const r of inventory.routes) {
    const shots = [...(hits.get(r.path) ?? [])];
    const missingParts: string[] = [];
    // `/settings/<page>/:section` must be shot for every declared section.
    const settingsMatch = /^\/settings\/([^/]+)\/:section$/.exec(r.path);
    const page = settingsMatch ? inventory.settings.find((s) => s.pageId === settingsMatch[1]) : undefined;
    if (page) {
      for (const section of page.sections) {
        // A section can also have a route of its own, which then takes its shots.
        shots.push(...(hits.get(`/settings/${page.pageId}/${section}`) ?? []).values().filter((file) => !shots.includes(file)));
        if (!allPaths.has(`/settings/${page.pageId}/${section}`)) missingParts.push(`section ${section}`);
      }
    }
    if (r.path === "/systems/:systemId/:tab") {
      const seen = concretePaths.get(r.path) ?? new Set<string>();
      for (const tab of inventory.systemTabs) {
        if (tab === "overview") continue;
        if (![...seen].some((p) => p.endsWith(`/${tab}`))) missingParts.push(`tab ${tab}`);
      }
    }
    if (r.path === "/signals/:kind") {
      const seen = concretePaths.get(r.path) ?? new Set<string>();
      for (const k of ["logs", "metrics", "traces"]) if (!seen.has(`/signals/${k}`)) missingParts.push(`kind ${k}`);
    }
    const gaps = missingParts.filter((m) => KNOWN_GAPS.has(`${r.path}|${m}`));
    const hard = missingParts.filter((m) => !KNOWN_GAPS.has(`${r.path}|${m}`));
    rows.push({
      pattern: r.path,
      pluginId: r.pluginId,
      source: sourceOf({ pluginId: r.pluginId, loader: r.loader }),
      shots,
      covered: shots.length > 0 && hard.length === 0,
      missingParts: [...hard, ...gaps.map((g) => `${g} (known gap: ${KNOWN_GAPS.get(`${r.path}|${g}`)})`)],
    });
  }
  for (const r of inventory.shell) {
    if (r.path === "*") continue;
    const shots = [...(hits.get(r.path) ?? [])];
    rows.push({ pattern: r.path, pluginId: "shell", source: "core/frontend/src/App.tsx", shots, covered: shots.length > 0, missingParts: [] });
  }
  return rows;
}

// ---- dialog-like components -----------------------------------------------------

const KINDS: Record<string, RegExp> = {
  dialog: /<Dialog\b|<DialogContent|<AlertDialog/,
  sheet: /<Sheet\b|<SheetContent|<Drawer\b/,
  confirm: /ConfirmationModal|useConfirm\(|<ConfirmDialog/,
  danger: /<DangerZone/,
  popover: /<Popover\b/,
  menu: /<Menu\b|<DropdownMenu|<RowActions|<MenuItem/,
};

export interface DialogRow {
  file: string;
  kinds: string[];
  covered: boolean;
  by: string[];
}

function literalsOf(source: string): string[] {
  const out = new Set<string>();
  for (const m of source.matchAll(/>\s*([A-Z][^<>{}\n]{5,80}?)\s*</g)) out.add(m[1]!.trim());
  for (const m of source.matchAll(/(?:title|label|description|placeholder|confirmLabel|aria-label)=["']([^"'{}\n]{8,80})["']/g)) out.add(m[1]!);
  for (const m of source.matchAll(/(?:title|label|confirmText|confirmLabel|message)\s*:\s*["'`]([^"'`$\n]{8,80})["'`]/g)) out.add(m[1]!);
  return [...out].map((x) => x.toLowerCase());
}

export async function dialogCoverage({ records }: { records: readonly ShotRecord[] }): Promise<DialogRow[]> {
  const overlayTexts = records.flatMap((r) => r.overlayText.map((t) => ({ t: t.toLowerCase(), file: r.file })));
  const declared = new Map<string, string[]>();
  for (const r of records) for (const c of r.covers) (declared.get(c) ?? declared.set(c, []).get(c)!).push(r.file);
  const rows: DialogRow[] = [];
  const files: string[] = [];
  for (const g of ["core/*-frontend/src/**/*.tsx", "plugins/*-frontend/src/**/*.tsx", "core/frontend/src/**/*.tsx"]) {
    for await (const f of new Glob(g).scan({ cwd: REPO_ROOT })) files.push(f);
  }
  for (const file of files.toSorted()) {
    if (/\.(test|stories)\.|node_modules/.test(file)) continue;
    const text = await Bun.file(path.join(REPO_ROOT, file)).text();
    const kinds = Object.entries(KINDS).filter(([, re]) => re.test(text)).map(([k]) => k);
    if (kinds.length === 0) continue;
    const by = new Set<string>(declared.get(file));
    if (by.size === 0) {
      const lits = literalsOf(text);
      for (const o of overlayTexts) {
        const hit = lits.filter((l) => o.t.includes(l));
        if (hit.length >= 2 || hit.some((l) => l.length >= 10)) by.add(o.file);
        if (by.size >= 3) break;
      }
    }
    rows.push({ file, kinds, covered: by.size > 0, by: [...by].slice(0, 3) });
  }
  return rows;
}

// ---- writers -----------------------------------------------------------------------

export async function writeIssues({ records, failed: failedIn }: { records: readonly ShotRecord[]; failed: readonly { area: string; name: string; reason: string }[] }): Promise<number> {
  let failed = failedIn;
  // A failed attempt that a later run retook is no longer a failure.
  const taken = new Set(records.map((r) => `${r.name} (${r.variant})`));
  failed = failed.filter((f) => !taken.has(f.name));
  const issues = records
    .filter((r) => r.consoleErrors.length > 0 || r.failedRequests.length > 0 || r.overflowX || r.clipped.length > 0 || r.offscreen.length > 0 || r.flags.length > 0)
    .map((r) => ({
      file: r.file,
      area: r.area,
      route: r.route,
      viewport: `${r.variant} ${r.width}`,
      state: r.state,
      consoleErrors: r.consoleErrors,
      failedRequests: r.failedRequests,
      horizontalOverflow: r.overflowX ?? null,
      clippedText: r.clipped,
      outsideViewport: r.offscreen,
      flags: r.flags,
    }));
  await writeFile(path.join(QA_OUT_DIR, "ISSUES.json"), JSON.stringify({ shots: records.length, withIssues: issues.length, failedEntries: failed, issues }, null, 1));
  return issues.length;
}

const letterOf = (area: string): AreaLetter => (Object.entries(AREAS).find(([, v]) => v === area)?.[0] ?? "I") as AreaLetter;

export async function writeManifest({
  records,
  inventory,
  storybook,
}: {
  records: readonly ShotRecord[];
  inventory: Inventory;
  storybook: { file: string; title: string; theme: string }[];
}): Promise<void> {
  const patterns = inventory.routes.map((r) => r.path);
  const byPattern = new Map(inventory.routes.map((r) => [r.path, r]));
  const lines: string[] = ["# QA shot manifest", "", `${records.length + storybook.length} shots. Columns: area, page/state, viewport, theme, file, source file of the page.`, ""];
  for (const letter of Object.keys(AREAS) as AreaLetter[]) {
    if (letter === "J") continue;
    const rows = records.filter((r) => letterOf(r.area) === letter);
    lines.push(`## ${AREAS[letter]} (${rows.length})`, "", "| Area | Page / state | Viewport | Theme | File | Source |", "|---|---|---|---|---|---|");
    for (const r of rows.toSorted((a, b) => a.file.localeCompare(b.file))) {
      const pat = bestRoute({ concrete: r.route, patterns });
      const reg = pat ? byPattern.get(pat) : undefined;
      const source = r.covers[0] ?? (reg ? sourceOf({ pluginId: reg.pluginId, loader: reg.loader }) : "core/frontend/src/App.tsx");
      const theme = r.variant === "dark" ? "dark" : "light";
      lines.push(`| ${letter} | ${r.state.replaceAll("|", "/")} (${r.route.split("?")[0]}) | ${r.variant} ${r.width}px | ${theme} | ${r.file} | ${source} |`);
    }
    lines.push("");
  }
  lines.push(`## ${AREAS.J} (${storybook.length})`, "", "| Area | Story | Viewport | Theme | File | Source |", "|---|---|---|---|---|---|");
  for (const s of storybook) lines.push(`| J | ${s.title} | 1100px | ${s.theme} | ${s.file} | core/ui/src (story ${s.title}) |`);
  await writeFile(path.join(QA_OUT_DIR, "MANIFEST.md"), lines.join("\n"));
}

export async function writeCoverage({
  rows,
  dialogs,
  shots,
}: {
  rows: readonly RouteRow[];
  dialogs: readonly DialogRow[];
  shots: number;
}): Promise<{ missingRoutes: RouteRow[]; uncoveredDialogs: DialogRow[] }> {
  const missingRoutes = rows.filter((r) => !r.covered);
  const uncoveredDialogs = dialogs.filter((d) => !d.covered);
  const md: string[] = [
    "# QA coverage",
    "",
    `${shots} shots. Routes: ${rows.length - missingRoutes.length}/${rows.length} covered. Dialog-like components: ${dialogs.length - uncoveredDialogs.length}/${dialogs.length} covered.`,
    "",
    "## Routes without a shot (the QA set fails on these)",
    "",
    ...(missingRoutes.length === 0 ? ["none"] : missingRoutes.map((r) => `- \`${r.pattern}\` (${r.pluginId}, ${r.source})${r.missingParts.length > 0 ? ` missing: ${r.missingParts.join(", ")}` : ""}`)),
    "",
    "## Dialog-like components without a shot",
    "",
    ...(uncoveredDialogs.length === 0 ? ["none"] : uncoveredDialogs.map((d) => `- \`${d.file}\` (${d.kinds.join(", ")})`)),
    "",
    "## All routes",
    "",
    "| Route | Plugin | Source | Shots | Covered |",
    "|---|---|---|---|---|",
    ...rows.map((r) => `| \`${r.pattern}\` | ${r.pluginId} | ${r.source} | ${r.shots.length} | ${r.covered ? "yes" : "NO"} |`),
    "",
    "## All dialog-like components",
    "",
    "| Component file | Kinds | Covered | Shot |",
    "|---|---|---|---|",
    ...dialogs.map((d) => `| ${d.file} | ${d.kinds.join(", ")} | ${d.covered ? "yes" : "NO"} | ${d.by[0] ?? ""} |`),
  ];
  await writeFile(path.join(QA_OUT_DIR, "COVERAGE.md"), md.join("\n"));
  await writeFile(path.join(QA_OUT_DIR, "coverage.json"), JSON.stringify({ routes: rows, dialogs }, null, 1));
  return { missingRoutes, uncoveredDialogs };
}
