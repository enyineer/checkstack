#!/usr/bin/env bun
/**
 * Storybook story runner: render smoke test + axe accessibility check for every
 * story of the STATIC Storybook build, in light and dark theme.
 *
 * Serves `storybook-static/` on a free local port, opens each story's iframe in
 * Chromium (Playwright), waits for Storybook's render event (a story that throws
 * fails), then runs axe-core (WCAG 2.x A/AA) on `#storybook-root`. Any
 * violation fails; there is no baseline and no per-story opt-out (see
 * storybook-a11y.logic.ts).
 *
 * In the same visit it checks that the story shows what its name says: some text,
 * the picked theme, and the state it is named after (story-state.logic.ts).
 *
 * Then every story opens once more on an emulated phone, where every control
 * must give a finger 44 by 44 px (`touch-target`), no small
 * box may be blown up to that size (`stretched-box`), and nothing may be wider than
 * a 320px window (`story-too-wide`).
 *
 * Usage (from core/ui; build first with `bun run storybook:build`, Chromium from
 * `bun run playwright:install` at the repo root):
 *   bun run storybook:test
 *   bun run storybook:test -- --themes=light          # one theme only
 *   bun run storybook:test -- --filter=components-     # story ids containing a string
 *   bun run storybook:test -- --only=touch             # the touch pass alone (or --only=axe)
 *   bun run storybook:test -- --shard=2/4              # one of four parts (CI runs them side by side)
 */

import { existsSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import {
  chromium,
  errors,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { z } from "zod";
import {
  A11Y_THEMES,
  AXE_WCAG_TAGS,
  evaluateStory,
  formAlignmentViolations,
  formatSummary,
  isFailure,
  selectStories,
  shardOf,
  storybookIndexSchema,
  smallTouchTargets,
  stretchedBoxes,
  stalePendingEntries,
  storyKey,
  TOUCH_TARGET_RULE_ID,
  TOUCH_VIEWPORT,
  touchPendingEntry,
  type A11yTheme,
  type MeasuredControl,
  type MeasuredFormRow,
  type StoryOutcome,
} from "./storybook-a11y.logic.ts";
import { listsScrollingSideways } from "./list-width.ts";
import {
  NARROW_PENDING,
  NARROW_WIDTH,
  overflowPx,
  sameLookingStories,
  storyNames,
  storyStateViolations,
} from "./story-state.logic.ts";
import { misalignedControlRows } from "@checkstack/test-dom-setup/control-rows";
import { measureStory } from "./story-state.page.ts";

const uiRoot = path.resolve(import.meta.dirname, "..");
const staticDir = path.join(uiRoot, "storybook-static");
const RENDER_TIMEOUT_MS = 20_000;

function argValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

function parseThemes(): A11yTheme[] {
  const raw = argValue("themes");
  if (!raw) return [...A11Y_THEMES];
  const themes = raw.split(",").map((theme) => theme.trim());
  for (const theme of themes) {
    if (!(A11Y_THEMES as readonly string[]).includes(theme)) {
      throw new Error(`Unknown theme "${theme}" (expected ${A11Y_THEMES.join(", ")})`);
    }
  }
  return themes as A11yTheme[];
}

function serveStatic(): ReturnType<typeof Bun.serve> {
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      const relative = decodeURIComponent(pathname).replace(/^\/+/, "");
      const target = path.resolve(staticDir, relative || "index.html");
      // Never serve outside the static build.
      if (target !== staticDir && !target.startsWith(staticDir + path.sep)) {
        return new Response("Forbidden", { status: 403 });
      }
      const file = Bun.file(target);
      if (await file.exists()) return new Response(file);
      const index = Bun.file(path.join(target, "index.html"));
      if (await index.exists()) return new Response(index);
      return new Response("Not found", { status: 404 });
    },
  });
}

/**
 * Installed before Storybook's own scripts run: records the outcome of the
 * first render on `window.__csRenderResult` (a plain value; the first event
 * wins), from the preview channel's events. The runner POLLS for it instead of
 * awaiting an in-page promise: a long-pending `page.evaluate` promise has
 * failed on loaded CI runners with "Resulting promise was garbage collected",
 * on whichever story happened to be in flight (a plain DynamicIcon story once,
 * the ScriptTestPanel editor story another time).
 */
function installRenderProbe(): void {
  type Channel = {
    on: (event: string, listener: (payload: unknown) => void) => void;
  };
  type ProbeWindow = typeof globalThis & {
    __csRenderResult?: { ok: boolean; error?: string };
    __STORYBOOK_ADDONS_CHANNEL__?: Channel;
  };
  const probeWindow = globalThis as ProbeWindow;
  // eslint-disable-next-line unicorn/consistent-function-scoping -- this function is serialized into the page by addInitScript, so it cannot reference module scope
  const describe = (payload: unknown): string => {
    if (payload && typeof payload === "object") {
      const record = payload as Record<string, unknown>;
      for (const key of ["message", "description", "title"]) {
        if (typeof record[key] === "string") return record[key] as string;
      }
    }
    return String(payload);
  };
  const recordOutcome = (outcome: { ok: boolean; error?: string }) => {
    probeWindow.__csRenderResult ??= outcome;
  };
  const attach = () => {
    const channel = probeWindow.__STORYBOOK_ADDONS_CHANNEL__;
    if (!channel) {
      setTimeout(attach, 5);
      return;
    }
    channel.on("storyRendered", () => recordOutcome({ ok: true }));
    for (const event of [
      "storyErrored",
      "storyThrewException",
      "playFunctionThrewException",
      "storyMissing",
    ]) {
      channel.on(event, (payload) =>
        recordOutcome({ ok: false, error: `${event}: ${describe(payload)}` }),
      );
    }
  };
  attach();
}

const renderOutcomeSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
});
type RenderOutcome = z.infer<typeof renderOutcomeSchema>;

/**
 * Wait for the probe's render outcome by polling short evaluations, so no
 * in-page promise has to stay pending for the whole render.
 */
async function waitForRender({ page }: { page: Page }): Promise<RenderOutcome> {
  try {
    const handle = await page.waitForFunction(
      () =>
        (globalThis as typeof globalThis & { __csRenderResult?: unknown })
          .__csRenderResult ?? false,
      undefined,
      { timeout: RENDER_TIMEOUT_MS, polling: 50 },
    );
    const value: unknown = await handle.jsonValue();
    await handle.dispose();
    return renderOutcomeSchema.parse(value);
  } catch (error) {
    if (error instanceof errors.TimeoutError) {
      return { ok: false, error: "timed out waiting for storyRendered" };
    }
    throw error;
  }
}

/**
 * Let finite entry animations and transitions finish (axe would read their
 * blended mid-animation colors), bounded at 3s. Polled for the same reason as
 * {@link waitForRender}; an infinite animation never blocks it.
 */
async function waitForAnimations({ page }: { page: Page }): Promise<void> {
  try {
    await page.waitForFunction(
      () =>
        document
          .getAnimations()
          .every(
            (animation) =>
              animation.playState !== "running" ||
              animation.effect?.getTiming().iterations === Infinity,
          ),
      undefined,
      { timeout: 3000, polling: 50 },
    );
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
  }
}

interface StoryResult {
  key: string;
  outcome: StoryOutcome;
  violations: { id: string; help: string; helpUrl: string; nodes: number }[];
  /** Hash of the screenshot, to find stories that look the same. */
  picture?: string;
}

/** Give a story the window it asks for (`globals.viewport`, set by the preview's frame). */
async function applyAskedWidth({ page }: { page: Page }): Promise<void> {
  const asked = await page.locator("[data-story-content]").getAttribute("data-window-width");
  if (asked === null) return;
  await page.setViewportSize({ width: Number(asked), height: 900 });
}

async function checkStory({
  context,
  baseUrl,
  storyId,
  name,
  theme,
  settleMs,
}: {
  context: BrowserContext;
  baseUrl: string;
  storyId: string;
  name: string;
  theme: A11yTheme;
  /** Extra wait before axe runs; raised on the retry of a failing story. */
  settleMs: number;
}): Promise<StoryResult> {
  const key = storyKey({ storyId, theme });
  const page = await context.newPage();
  // Name a renderer crash in the failure instead of only the evaluate error it
  // causes, so a CI flake says what actually happened.
  let crashed = false;
  page.on("crash", () => {
    crashed = true;
  });
  try {
    const url = `${baseUrl}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story&globals=theme:${theme}`;
    await page.goto(url, { waitUntil: "load" });
    const render = await waitForRender({ page });
    if (!render.ok) {
      return {
        key,
        outcome: evaluateStory({
          violationIds: [],
          renderError: render.error ?? "unknown render error",
        }),
        violations: [],
      };
    }

    await applyAskedWidth({ page });
    // Let entry transitions and lazy content (Monaco, charts) settle so axe
    // does not read mid-animation colors or a half-rendered editor.
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(settleMs);
    // Entry transitions (fades, gauge sweeps, counters) change colors while
    // they run, and axe would read the blended mid-animation value. Wait for
    // every running animation and transition to finish first.
    await waitForAnimations({ page });
    const axe = await new AxeBuilder({ page })
      // The body, not the story root: menus, dialogs and toasts sit next to it.
      .include("body")
      .exclude(".sb-wrapper")
      // What an open modal layer covers cannot be reached until it closes.
      .exclude("[data-aria-hidden=true]")
      .withTags(AXE_WCAG_TAGS)
      .analyze();
    const violations = axe.violations.map((violation) => ({
      id: violation.id,
      help: violation.help,
      helpUrl: violation.helpUrl,
      nodes: violation.nodes.length,
    }));
    // Form rows side by side must share their control line (FormGrid subgrid).
    const grids: MeasuredFormRow[][] = await page.evaluate(() =>
      [...document.querySelectorAll("[data-form-grid]")].map((grid) =>
        [...grid.querySelectorAll(":scope > [data-form-row]")]
          .filter((row) => row.querySelector("[data-form-control]") !== null)
          .map((row) => ({
            rowTop: row.getBoundingClientRect().top,
            controlTop: (row.querySelector("[data-form-control]") as Element).getBoundingClientRect().top,
          })),
      ),
    );
    const alignment = formAlignmentViolations({ grids });
    for (const id of alignment) {
      violations.push({
        id,
        help: "Rows side by side in a FormGrid must share their control line",
        helpUrl: "",
        nodes: grids.length,
      });
    }
    const wideLists = await listsScrollingSideways({ page });
    if (wideLists.length > 0) {
      violations.push({
        id: "list-scrolls-sideways",
        help: `A list drops columns or becomes cards, it never scrolls sideways (${wideLists.join(", ")})`,
        helpUrl: "",
        nodes: wideLists.length,
      });
    }
    const uneven = await page.evaluate(misalignedControlRows);
    if (uneven.length > 0) {
      violations.push({
        id: "controls-off-line",
        help: `Controls side by side sit on one line (${uneven.join("; ")})`,
        helpUrl: "",
        nodes: uneven.length,
      });
    }
    const facts = await page.evaluate(measureStory);
    for (const { id, help } of storyStateViolations({ storyId, name, theme, facts })) {
      violations.push({ id, help, helpUrl: "", nodes: 1 });
    }
    return {
      key,
      outcome: evaluateStory({
        violationIds: violations.map((violation) => violation.id),
      }),
      violations,
      picture: Bun.hash(await page.screenshot({ fullPage: true })).toString(16),
    };
  } catch (error) {
    // Navigation / axe failures count as a render error for this story rather
    // than aborting the whole run.
    return {
      key,
      outcome: evaluateStory({
        violationIds: [],
        renderError: crashed ? `renderer crashed (${String(error)})` : String(error),
      }),
      violations: [],
    };
  } finally {
    await page.close();
  }
}

/**
 * Every control of the open story with its size and whether a finger beside its
 * center still hits it. Left out: a link or button inside a sentence (WCAG 2.5.5
 * exempts it), what is hidden or disabled, and Monaco's own widgets.
 */
function measureControls(): MeasuredControl[] {
  const selector = [
    "button",
    "a[href]",
    "input:not([type=hidden])",
    "select",
    "textarea",
    "[role=button]",
    "[role=switch]",
    "[role=checkbox]",
    "[role=radio]",
    "[role=tab]",
    "[role=option]",
    "[role=menuitem]",
    "[role=menuitemradio]",
  ].join(",");
  const reach = 21;
  const invisible = /^transparent$|[,/] ?0\)$/;
  // One line of small text in a border or fill of its own; not a row, a field or an icon.
  const isSmallBox = ({ element, style }: { element: HTMLElement; style: CSSStyleDeclaration }) => {
    if (!element.matches("button,a[href]") || element.matches("[role=combobox],[role=menuitem],[role=option]")) {
      return false;
    }
    if (!element.textContent?.trim() || Number.parseFloat(style.fontSize) > 12) return false;
    const range = document.createRange();
    range.selectNodeContents(element);
    if (range.getBoundingClientRect().height > 24) return false;
    const bordered = [style.borderTopWidth, style.borderLeftWidth].every((w) => w !== "0px") && !invisible.test(style.borderTopColor);
    return bordered || !invisible.test(style.backgroundColor);
  };
  const controls: MeasuredControl[] = [];
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    if (element.closest("[inert],[aria-hidden=true],.monaco-editor,.sb-wrapper")) continue;
    if (element.matches(":disabled,[aria-disabled=true]")) continue;
    const style = getComputedStyle(element);
    if (style.display === "inline" || style.visibility === "hidden" || style.pointerEvents === "none") continue;
    element.scrollIntoView({ block: "center", inline: "center" });
    const box = element.getBoundingClientRect();
    // A visually hidden native input (1px): its visible stand-in is measured.
    if (box.width <= 1 || box.height <= 1) continue;
    const inSentence =
      style.display.startsWith("inline") &&
      [...(element.parentElement?.childNodes ?? [])].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      );
    if (inSentence) continue;
    const labels = [...((element as HTMLInputElement).labels ?? [])];
    // Tapping a control's label works it too, so both are one target.
    const boxes = [box, ...labels.map((label) => label.getBoundingClientRect())];
    const width = Math.max(...boxes.map((b) => b.right)) - Math.min(...boxes.map((b) => b.left));
    const height = Math.max(...boxes.map((b) => b.bottom)) - Math.min(...boxes.map((b) => b.top));
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const hits = (dx: number, dy: number) => {
      const target = document.elementFromPoint(x + dx, y + dy);
      // Its own open menu or popover may lie over a control.
      const popup = "[data-radix-popper-content-wrapper]";
      if (target?.closest(popup) && !element.closest(popup)) return true;
      return (
        target !== null &&
        (element.contains(target) || labels.some((label) => label.contains(target)))
      );
    };
    controls.push({
      name: `${element.getAttribute("role") ?? element.tagName.toLowerCase()} ${(
        element.getAttribute("aria-label") ??
        element.textContent ??
        ""
      )
        .trim()
        .slice(0, 40)}`.trim(),
      width,
      height,
      boxHeight: box.height,
      smallText: isSmallBox({ element, style }),
      reachable:
        (width >= 44 || (hits(-reach, 0) && hits(reach, 0))) &&
        (height >= 44 || (hits(0, -reach) && hits(0, reach))),
    });
  }
  return controls;
}

/** The touch pass for one story: controls too small for a finger, pixels too wide for a small phone. */
async function checkTouch({
  context,
  baseUrl,
  storyId,
}: {
  context: BrowserContext;
  baseUrl: string;
  storyId: string;
}): Promise<{
  small: MeasuredControl[];
  stretched: MeasuredControl[];
  tooWide: number;
  error?: string;
}> {
  const page = await context.newPage();
  try {
    await page.goto(
      `${baseUrl}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story&globals=theme:light`,
      { waitUntil: "load" },
    );
    const render = await waitForRender({ page });
    if (!render.ok) return { small: [], stretched: [], tooWide: 0, error: render.error ?? "unknown render error" };
    await page.waitForLoadState("networkidle");
    await waitForAnimations({ page });
    const controls = await page.evaluate(measureControls);
    const small = smallTouchTargets({ controls });
    const stretched = stretchedBoxes({ controls });
    await page.setViewportSize({ width: NARROW_WIDTH, height: TOUCH_VIEWPORT.height });
    await page.waitForTimeout(100);
    const { scrollWidth, onPurpose } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      onPurpose: document.querySelector("[data-wider-than-phone]") !== null,
    }));
    if (onPurpose) return { small, stretched, tooWide: 0 };
    return { small, stretched, tooWide: overflowPx({ scrollWidth, windowWidth: NARROW_WIDTH }) };
  } catch (error) {
    return { small: [], stretched: [], tooWide: 0, error: String(error) };
  } finally {
    await page.close();
  }
}

/** Run the touch pass over the stories; returns the report lines, empty when clean. */
async function touchPass({
  browser,
  baseUrl,
  storyIds,
  workers,
}: {
  browser: Browser;
  baseUrl: string;
  storyIds: readonly string[];
  workers: number;
}): Promise<string[]> {
  const context = await newAuditContext({ browser, touch: true });
  const problems: string[] = [];
  const wide: string[] = [];
  const tooSmall: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < storyIds.length) {
      const storyId = storyIds[next++];
      if (storyId === undefined) break;
      let result = await checkTouch({ context, baseUrl, storyId });
      // One retry, like the axe pass: a page can fail or shift under load.
      if (result.error || result.small.length > 0 || result.stretched.length > 0 || result.tooWide > 0) {
        result = await checkTouch({ context, baseUrl, storyId });
      }
      if (result.error) problems.push(`✗ ${storyId}: ${result.error}`);
      if (result.tooWide > 0) {
        wide.push(storyId);
        if (touchPendingEntry({ storyId, pending: NARROW_PENDING }) === undefined) {
          problems.push(`✗ ${storyId}: story-too-wide: ${result.tooWide}px wider than a ${NARROW_WIDTH}px window`);
        }
      }
      if (result.stretched.length > 0) {
        const names = result.stretched.map((control) => `${control.name} (${Math.round(control.boxHeight)}px)`);
        problems.push(`✗ ${storyId}: stretched-box: ${[...new Set(names)].join(", ")}`);
      }
      if (result.small.length === 0) continue;
      tooSmall.push(storyId);
      if (touchPendingEntry({ storyId }) !== undefined) continue;
      const list = result.small.map(
        ({ name, width, height }) => `${name} (${Math.round(width)}x${Math.round(height)})`,
      );
      problems.push(`✗ ${storyId}: ${TOUCH_TARGET_RULE_ID}: ${[...new Set(list)].join(", ")}`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, workers) }, worker));
  await context.close();
  for (const entry of stalePendingEntries({ checked: storyIds, tooSmall })) {
    problems.push(`✗ TOUCH_PENDING "${entry}": every control is large enough now, take the entry out.`);
  }
  for (const entry of stalePendingEntries({ checked: storyIds, tooSmall: wide, pending: NARROW_PENDING })) {
    problems.push(`✗ NARROW_PENDING "${entry}": every story fits a phone now, take the entry out.`);
  }
  console.log(`Touch: ${storyIds.length} stories measured, ${problems.length} problem(s).`);
  return problems.toSorted();
}

/** A browser context with the render probe installed. */
async function newAuditContext({
  browser,
  touch = false,
}: {
  browser: Browser;
  /** An emulated phone (`pointer: coarse`) instead of a desktop. */
  touch?: boolean;
}): Promise<BrowserContext> {
  const context = await browser.newContext({
    reducedMotion: "reduce",
    ...(touch ? { hasTouch: true, isMobile: true, viewport: TOUCH_VIEWPORT } : {}),
  });
  await context.addInitScript(installRenderProbe);
  return context;
}

async function main(): Promise<void> {
  if (!existsSync(path.join(staticDir, "index.json"))) {
    console.error(
      "storybook-static/index.json not found. Run `bun run storybook:build` first.",
    );
    process.exit(1);
  }
  const themes = parseThemes();
  const filter = argValue("filter");
  const workers = Number(argValue("workers") ?? "4");
  const only = z.enum(["axe", "touch"]).optional().parse(argValue("only"));

  const index = storybookIndexSchema.parse(
    await Bun.file(path.join(staticDir, "index.json")).json(),
  );
  const names = storyNames({ index });
  const storyIds = shardOf({
    items: selectStories({ index }).filter(
      (id) => filter === undefined || id.includes(filter),
    ),
    shard: argValue("shard"),
  });
  const jobs = only === "touch" ? [] : storyIds.flatMap((storyId) =>
    themes.map((theme) => ({ storyId, name: names.get(storyId) ?? "", theme })),
  );

  const server = serveStatic();
  const baseUrl = `http://127.0.0.1:${server.port}`;
  const browser = await chromium.launch();
  const context = await newAuditContext({ browser });

  const results: StoryResult[] = [];
  let touchProblems: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      if (!job) break;
      let result = await checkStory({
        context,
        baseUrl,
        settleMs: 150,
        ...job,
      });
      // axe results on async content (Monaco, virtualized lists) can differ
      // between runs, and Playwright itself can fail transiently under load
      // ("Resulting promise was garbage collected"): re-check a failing story
      // once, slower and in a FRESH browser context (so a renderer the shared
      // context lost cannot fail the retry too), before failing. A story that
      // really cannot render fails the retry as well.
      if (isFailure(result.outcome)) {
        const retryContext = await newAuditContext({ browser });
        try {
          result = await checkStory({
            context: retryContext,
            baseUrl,
            settleMs: 1500,
            ...job,
          });
        } finally {
          await retryContext.close();
        }
      }
      results.push(result);
      if (isFailure(result.outcome)) {
        console.error(`✗ ${result.key}`);
        for (const violation of result.violations) {
          console.error(
            `    ${violation.id}: ${violation.help} [${violation.nodes} node(s)] ${violation.helpUrl}`,
          );
        }
      }
    }
  };
  console.log(`Checking ${jobs.length} story render(s) at ${baseUrl} with ${workers} worker(s)...`);
  try {
    await Promise.all(Array.from({ length: Math.max(1, workers) }, worker));
    if (only !== "axe") touchProblems = await touchPass({ browser, baseUrl, storyIds, workers });
  } finally {
    await browser.close();
    server.stop(true);
  }

  results.sort((a, b) => a.key.localeCompare(b.key));

  const summary = formatSummary({ outcomes: results });
  const sameLooking = sameLookingStories({
    // One theme is enough, and the light key is the story id itself.
    pictures: new Map(
      results.flatMap(({ key, picture }) =>
        picture !== undefined && names.has(key) ? [[key, picture] as const] : [],
      ),
    ),
  });
  const failed = sameLooking.length > 0 || results.some((result) => isFailure(result.outcome));
  for (const line of summary) (failed ? console.error : console.log)(line);
  for (const ids of sameLooking) {
    console.error(`✗ ${ids.join(", ")}: story-same-picture: these stories look identical, so one of them does not show its state`);
  }
  for (const problem of touchProblems) console.error(problem);
  if (failed || touchProblems.length > 0) process.exit(1);
}

if (import.meta.main) {
  await main();
}
