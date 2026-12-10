#!/usr/bin/env bun
/**
 * Storybook story runner: render smoke test + axe accessibility check for every
 * story of the STATIC Storybook build, in light and dark theme.
 *
 * Serves `storybook-static/` on a free local port, opens each story's iframe in
 * Chromium (Playwright), waits for Storybook's render event (a story that throws
 * fails), then runs axe-core (WCAG 2.x A/AA) on `#storybook-root`. Results are
 * compared with `.storybook/a11y-baseline.json` (see storybook-a11y.logic.ts).
 *
 * Per-story switches (the same parameter the a11y addon panel reads):
 *   parameters: { a11y: { test: "off" } }   // skip the axe check
 *   parameters: { a11y: { test: "todo" } }  // report, never fail
 *
 * Usage (from core/ui; build first with `bun run storybook:build`, Chromium from
 * `bun run playwright:install` at the repo root):
 *   bun run storybook:test
 *   bun run storybook:test -- --themes=light          # one theme only
 *   bun run storybook:test -- --filter=components-     # story ids containing a string
 *   bun run storybook:test -- --update-baseline       # rewrite the baseline (reviewed!)
 */

import { existsSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { chromium, type BrowserContext } from "@playwright/test";
import {
  A11Y_THEMES,
  AXE_WCAG_TAGS,
  a11yBaselineSchema,
  baselineKey,
  buildBaseline,
  evaluateStory,
  formatSummary,
  isFailure,
  selectStories,
  storybookIndexSchema,
  type A11yMode,
  type A11yTheme,
  type StoryOutcome,
} from "./storybook-a11y.logic.ts";

const uiRoot = path.resolve(import.meta.dirname, "..");
const staticDir = path.join(uiRoot, "storybook-static");
const baselinePath = path.join(uiRoot, ".storybook", "a11y-baseline.json");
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
 * Installed before Storybook's own scripts run: resolves `window.__csRender`
 * with the outcome of the first render, from the preview channel's events.
 */
function installRenderProbe(): void {
  type Channel = {
    on: (event: string, listener: (payload: unknown) => void) => void;
  };
  type ProbeWindow = typeof globalThis & {
    __csRender?: Promise<{ ok: boolean; error?: string }>;
    __STORYBOOK_ADDONS_CHANNEL__?: Channel;
  };
  const probeWindow = globalThis as ProbeWindow;
  probeWindow.__csRender = new Promise((resolve) => {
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
    const attach = () => {
      const channel = probeWindow.__STORYBOOK_ADDONS_CHANNEL__;
      if (!channel) {
        setTimeout(attach, 5);
        return;
      }
      channel.on("storyRendered", () => resolve({ ok: true }));
      for (const event of [
        "storyErrored",
        "storyThrewException",
        "playFunctionThrewException",
        "storyMissing",
      ]) {
        channel.on(event, (payload) =>
          resolve({ ok: false, error: `${event}: ${describe(payload)}` }),
        );
      }
    };
    attach();
  });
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
  baseline,
  settleMs,
}: {
  context: BrowserContext;
  baseUrl: string;
  storyId: string;
  theme: A11yTheme;
  baseline: ReturnType<typeof a11yBaselineSchema.parse>;
  /** Extra wait before axe runs; raised on the retry of a failing story. */
  settleMs: number;
}): Promise<StoryResult> {
  const key = baselineKey({ storyId, theme });
  const page = await context.newPage();
  try {
    const url = `${baseUrl}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story&globals=theme:${theme}`;
    await page.goto(url, { waitUntil: "load" });
    const render = await page.evaluate(
      (timeout) =>
        Promise.race([
          (globalThis as typeof globalThis & { __csRender?: Promise<{ ok: boolean; error?: string }> })
            .__csRender ?? Promise.resolve({ ok: false, error: "render probe missing" }),
          new Promise<{ ok: boolean; error?: string }>((resolve) =>
            setTimeout(() => resolve({ ok: false, error: "timed out waiting for storyRendered" }), timeout),
          ),
        ]),
      RENDER_TIMEOUT_MS,
    );
    if (!render.ok) {
      return {
        key,
        outcome: evaluateStory({
          key,
          mode: "error",
          violationIds: [],
          baseline,
          renderError: render.error ?? "unknown render error",
        }),
        violations: [],
      };
    }

    const mode = await page.evaluate(async (id): Promise<string | undefined> => {
      type Preview = {
        storyStoreValue?: {
          loadStory: (input: { storyId: string }) => Promise<{
            parameters?: { a11y?: { test?: string } };
          }>;
        };
      };
      const preview = (globalThis as typeof globalThis & { __STORYBOOK_PREVIEW__?: Preview })
        .__STORYBOOK_PREVIEW__;
      const story = await preview?.storyStoreValue?.loadStory({ storyId: id });
      return story?.parameters?.a11y?.test;
    }, storyId);
    const a11yMode: A11yMode =
      mode === "off" || mode === "todo" ? mode : "error";
    if (a11yMode === "off") {
      return {
        key,
        outcome: evaluateStory({ key, mode: "off", violationIds: [], baseline }),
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
    await page.evaluate(async () => {
      const finished = Promise.all(
        document.getAnimations().map((animation) => animation.finished.catch(() => {})),
      );
      await Promise.race([finished, new Promise((resolve) => setTimeout(resolve, 3000))]);
    });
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
    return {
      key,
      outcome: evaluateStory({
        key,
        mode: a11yMode,
        violationIds: violations.map((violation) => violation.id),
        baseline,
      }),
      violations,
    };
  } catch (error) {
    // Navigation / axe failures count as a render error for this story rather
    // than aborting the whole run.
    return {
      key,
      outcome: evaluateStory({
        key,
        mode: "error",
        violationIds: [],
        baseline,
        renderError: String(error),
      }),
      violations: [],
    };
  } finally {
    await page.close();
  }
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
  const updateBaseline = process.argv.includes("--update-baseline");
  if (
    updateBaseline &&
    (filter !== undefined || themes.length !== A11Y_THEMES.length)
  ) {
    console.error(
      "--update-baseline rewrites the whole baseline; run it without --filter / --themes.",
    );
    process.exit(1);
  }

  const index = storybookIndexSchema.parse(
    await Bun.file(path.join(staticDir, "index.json")).json(),
  );
  const baseline = a11yBaselineSchema.parse(
    (await Bun.file(baselinePath).exists())
      ? await Bun.file(baselinePath).json()
      : { stories: {} },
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
  const context = await browser.newContext({ reducedMotion: "reduce" });
  await context.addInitScript(installRenderProbe);

  const results: StoryResult[] = [];
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      if (!job) break;
      let result = await checkStory({
        context,
        baseUrl,
        baseline,
        settleMs: 150,
        ...job,
      });
      // axe results on async content (Monaco, virtualised lists) can differ
      // between runs, and Playwright itself can fail transiently under load
      // ("Resulting promise was garbage collected"): re-check a failing story
      // once, slower, before failing. A story that really cannot render fails
      // the retry too.
      if (isFailure(result.outcome)) {
        result = await checkStory({
          context,
          baseUrl,
          baseline,
          settleMs: 1500,
          ...job,
        });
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

  if (updateBaseline) {
    const document = buildBaseline({
      results: results.map((result) => ({
        key: result.key,
        ruleIds: result.violations.map((violation) => violation.id),
      })),
    });
    await Bun.write(baselinePath, `${JSON.stringify(document, undefined, 2)}\n`);
    console.log(
      `Wrote ${path.relative(uiRoot, baselinePath)} (${Object.keys(document.stories).length} entries).`,
    );
    const renderErrors = results.filter(
      (result) => result.outcome.status === "render-error",
    );
    if (renderErrors.length > 0) process.exit(1);
    return;
  }

  const summary = formatSummary({ outcomes: results });
  const failed = results.some((result) => isFailure(result.outcome));
  for (const line of summary) (failed ? console.error : console.log)(line);
  if (failed) process.exit(1);
}

if (import.meta.main) {
  await main();
}
