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
 * Usage (from core/ui; build first with `bun run storybook:build`, Chromium from
 * `bun run playwright:install` at the repo root):
 *   bun run storybook:test
 *   bun run storybook:test -- --themes=light          # one theme only
 *   bun run storybook:test -- --filter=components-     # story ids containing a string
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
  storybookIndexSchema,
  storyKey,
  type A11yTheme,
  type MeasuredFormRow,
  type StoryOutcome,
} from "./storybook-a11y.logic.ts";
import { listsScrollingSideways } from "./list-width.ts";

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
  // eslint-disable-next-line unicorn/consistent-function-scoping -- this function is serialised into the page by addInitScript, so it cannot reference module scope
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
 * blended mid-animation colours), bounded at 3s. Polled for the same reason as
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
}

async function checkStory({
  context,
  baseUrl,
  storyId,
  theme,
  settleMs,
}: {
  context: BrowserContext;
  baseUrl: string;
  storyId: string;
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

    // Let entry transitions and lazy content (Monaco, charts) settle so axe
    // does not read mid-animation colours or a half-rendered editor.
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(settleMs);
    // Entry transitions (fades, gauge sweeps, counters) change colours while
    // they run, and axe would read the blended mid-animation value. Wait for
    // every running animation and transition to finish first.
    await waitForAnimations({ page });
    const axe = await new AxeBuilder({ page })
      .include("#storybook-root")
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
    return {
      key,
      outcome: evaluateStory({
        violationIds: violations.map((violation) => violation.id),
      }),
      violations,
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

/** A browser context with the render probe installed. */
async function newAuditContext({ browser }: { browser: Browser }): Promise<BrowserContext> {
  const context = await browser.newContext({ reducedMotion: "reduce" });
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

  const index = storybookIndexSchema.parse(
    await Bun.file(path.join(staticDir, "index.json")).json(),
  );
  const storyIds = selectStories({ index }).filter(
    (id) => filter === undefined || id.includes(filter),
  );
  const jobs = storyIds.flatMap((storyId) =>
    themes.map((theme) => ({ storyId, theme })),
  );

  const server = serveStatic();
  const baseUrl = `http://127.0.0.1:${server.port}`;
  const browser = await chromium.launch();
  const context = await newAuditContext({ browser });

  const results: StoryResult[] = [];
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
      // axe results on async content (Monaco, virtualised lists) can differ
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
  } finally {
    await browser.close();
    server.stop(true);
  }

  results.sort((a, b) => a.key.localeCompare(b.key));

  const summary = formatSummary({ outcomes: results });
  const failed = results.some((result) => isFailure(result.outcome));
  for (const line of summary) (failed ? console.error : console.log)(line);
  if (failed) process.exit(1);
}

if (import.meta.main) {
  await main();
}
