import type { Browser, BrowserContext, Page } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type {
  FinalEvent,
  Screenshot,
  StepResult,
  WorkerEvent,
  WorkerJob,
} from "../protocol";
import { EVENT_PREFIX, messageOf } from "./constants";
import { isBlockedHost, normalizeBlockEntry } from "./domain-block";
import { takeScreenshot } from "./capture";
import { withTimeout } from "./timeout";
import { loadPlaywright } from "./playwright";
import { MissingSecretError, secretNamesIn } from "./interpolate";
import { toPlaywrightLocator } from "./locators";
import { collectSnapshot } from "./snapshot";
import { runStep, type RunState, type RunnableStep, type StepOutcome } from "./steps";
import { VITALS_INIT_SCRIPT, readVitals, type VitalsReading } from "./vitals";

/**
 * The sandboxed browser worker. It reads ONE job from stdin, drives Chromium
 * through the steps with Playwright (pipe transport: no debugging port is ever
 * opened) and reports progress as `@@CSB@@ <json>` lines on stdout.
 *
 * It runs inside the script sandbox: a fresh network namespace whose egress the
 * kernel filters, a read-only root, and only its own scratch directory
 * writable. Playwright launches Chromium with its own sandbox ON.
 */

function emit(event: WorkerEvent | (FinalEvent & { t: "final" })): void {
  process.stdout.write(`${EVENT_PREFIX}${JSON.stringify(event)}\n`);
}

/**
 * The job comes from the file named on the command line (the sandbox's network
 * launcher runs the worker as a background job, which has no stdin), else from
 * stdin.
 */
async function readJob(): Promise<WorkerJob> {
  const file = process.argv[2];
  const text = file
    ? await Bun.file(file).text()
    : await new Response(Bun.stdin.stream()).text();
  return JSON.parse(text) as WorkerJob;
}

const CHROMIUM_ARGS = [
  "--disable-dev-shm-usage",
  "--disable-gpu",
  "--disable-quic",
  "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
  "--webrtc-ip-handling-policy=disable_non_proxied_udp",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-background-networking",
  "--disable-component-update",
  "--disable-default-apps",
  "--disable-extensions",
  "--disable-sync",
  "--disable-breakpad",
  "--metrics-recording-only",
  "--mute-audio",
  "--hide-scrollbars",
  "--disk-cache-size=1",
  "--media-cache-size=1",
  "--password-store=basic",
  "--use-mock-keychain",
];

/** Trust the operator's extra CAs in Chromium (its NSS database under HOME). */
function trustCertificates({ certificates }: { certificates: readonly string[] }): void {
  if (certificates.length === 0) return;
  const home = process.env.HOME ?? "/tmp";
  const database = path.join(home, ".pki", "nssdb");
  mkdirSync(database, { recursive: true });
  const init = Bun.spawnSync(["certutil", "-N", "-d", `sql:${database}`, "--empty-password"]);
  if (init.exitCode !== 0) {
    throw new Error(
      `Could not prepare the certificate store (certutil: ${init.stderr.toString().trim() || "failed"}). The browser image needs nss-tools to trust extra certificates.`,
    );
  }
  for (const [index, pem] of certificates.entries()) {
    const file = path.join(home, `ca-${index}.pem`);
    writeFileSync(file, pem);
    const added = Bun.spawnSync([
      "certutil",
      "-A",
      "-d",
      `sql:${database}`,
      "-t",
      "C,,",
      "-n",
      `checkstack-ca-${index}`,
      "-i",
      file,
    ]);
    if (added.exitCode !== 0) {
      throw new Error(`Could not trust a certificate: ${added.stderr.toString().trim()}`);
    }
  }
}

function hostOf({ url }: { url: string }): string | undefined {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

/** Pick which screenshots go into the final event, within the byte budget. */
function selectScreenshots({
  captured,
  results,
  mode,
  maxBytesTotal,
  explicit,
}: {
  captured: Map<string, Screenshot>;
  results: StepResult[];
  mode: WorkerJob["options"]["screenshots"]["mode"];
  maxBytesTotal: number;
  explicit: Set<string>;
}): Screenshot[] {
  if (mode === "off") return [];
  const failed = results.find((result) => result.status === "failed");
  const last = results.toReversed().find((result) => captured.has(result.id));
  const wanted: string[] = [];
  const add = (id: string | undefined) => {
    if (id !== undefined && captured.has(id) && !wanted.includes(id)) wanted.push(id);
  };
  // Priority: what failed, the explicit screenshot steps, the last page, the rest.
  add(failed?.id);
  for (const id of explicit) add(id);
  add(last?.id);
  if (mode === "all" || failed !== undefined) {
    for (const result of results) add(result.id);
  }
  const chosen: Screenshot[] = [];
  let used = 0;
  for (const id of wanted) {
    const shot = captured.get(id)!;
    if (used + shot.byteLength > maxBytesTotal) continue;
    used += shot.byteLength;
    chosen.push(shot);
  }
  // Keep the flow order, not the priority order.
  const order = new Map(results.map((result, index) => [result.id, index]));
  return chosen.toSorted((a, b) => (order.get(a.stepId) ?? 0) - (order.get(b.stepId) ?? 0));
}

async function main(): Promise<void> {
  const job = await readJob();
  const { options } = job;
  const startedAt = performance.now();
  const remainingMs = () => options.budgetMs - (performance.now() - startedAt);

  const secretValues = Object.values(job.secrets).filter((value) => value.length > 0);
  const stepResults: StepResult[] = [];
  const captured = new Map<string, Screenshot>();
  const explicitShots = new Set<string>();
  const counters = { fallbacksUsed: 0, consoleErrors: 0, failedRequests: 0, blocked: 0 };
  let lastStatus: number | undefined;
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;
  let pages: Page[] = [];
  let snapshot: FinalEvent["snapshot"];
  let finalVitals: VitalsReading = {};
  let failure:
    | { stepId?: string; failureClass: NonNullable<FinalEvent["failureClass"]>; message: string; transport: boolean }
    | undefined;
  let browserVersion: string | undefined;

  try {
    // Every secret the steps reference must have been delivered (a typo in a
    // password reference fails here, loudly, before anything is typed).
    for (const step of job.steps) {
      for (const text of JSON.stringify(step).split('"')) {
        for (const name of secretNamesIn({ text })) {
          if (job.secrets[name] === undefined) throw new MissingSecretError(name);
        }
      }
    }
    trustCertificates({
      certificates: job.caCertificates ?? [],
    });

    const { chromium, expect } = await loadPlaywright();
    browser = await chromium.launch({
      executablePath: job.executablePath,
      headless: true,
      // Chromium's own sandbox stays ON. Playwright adds --no-sandbox unless told otherwise.
      chromiumSandbox: true,
      timeout: Math.min(30_000, Math.max(5000, remainingMs())),
      args: CHROMIUM_ARGS,
      ...(options.proxy ? { proxy: options.proxy } : {}),
    });
    browserVersion = browser.version();
    emit({ t: "launched", browserVersion });

    context = await browser.newContext({
      viewport: options.viewport,
      deviceScaleFactor: options.deviceScaleFactor,
      isMobile: options.isMobile,
      hasTouch: options.hasTouch,
      ...(options.userAgent ? { userAgent: options.userAgent } : {}),
      ...(options.locale ? { locale: options.locale } : {}),
      ...(options.timezoneId ? { timezoneId: options.timezoneId } : {}),
      ...(options.colorScheme ? { colorScheme: options.colorScheme } : {}),
      acceptDownloads: false,
      serviceWorkers: "block",
      permissions: [],
      ignoreHTTPSErrors: false,
    });
    await context.addInitScript(VITALS_INIT_SCRIPT);

    const blocked = options.blockedDomains
      .map((entry) => normalizeBlockEntry({ entry }))
      .filter((entry): entry is string => entry !== undefined);
    if (blocked.length > 0) {
      await context.route("**/*", async (route) => {
        const host = hostOf({ url: route.request().url() });
        if (host !== undefined && isBlockedHost({ hostname: host, blocked })) {
          counters.blocked += 1;
          await route.abort("blockedbyclient");
        } else {
          await route.continue();
        }
      });
    }

    const track = (page: Page) => {
      pages.push(page);
      page.on("console", (message) => {
        if (message.type() === "error") counters.consoleErrors += 1;
      });
      page.on("pageerror", () => {
        counters.consoleErrors += 1;
      });
      page.on("requestfailed", (request) => {
        const reason = request.failure()?.errorText ?? "";
        if (!/BLOCKED_BY_CLIENT|ERR_ABORTED/.test(reason)) counters.failedRequests += 1;
      });
      page.on("response", (response) => {
        if (response.status() >= 400) counters.failedRequests += 1;
      });
      page.on("close", () => {
        pages = pages.filter((candidate) => candidate !== page);
      });
      // Only web pages: a navigation to another scheme ends the run.
      page.on("framenavigated", (frame) => {
        if (frame !== page.mainFrame()) return;
        const url = frame.url();
        if (!/^(https?:|about:|data:|blob:|chrome-error:)/i.test(url)) {
          page.close().catch(() => {});
        }
      });
    };
    context.on("page", track);
    const first = await context.newPage();
    // newPage fires the `page` event as well, so it is already tracked.
    const currentPage = () => pages.at(-1) ?? first;

    const variables: Record<string, Record<string, string>> = {};
    const state: RunState = {
      expect,
      context,
      currentPage,
      scope: { secrets: job.secrets, variables },
      secretValues,
      maskTargets: [],
      defaultTimeoutMs: options.stepTimeoutMs,
      remainingMs,
      counters,
      setLastStatus: (status) => {
        lastStatus = status;
      },
      maxScreenshotBytes: options.screenshots.maxBytesEach,
    };

    const total = job.steps.length;
    let stoppedAt = -1;
    for (const [index, raw] of job.steps.entries()) {
      const step = raw as unknown as RunnableStep;
      emit({ t: "stepStart", id: step.id, type: step.type });
      const { result, outcome } = await runStep({ state, step });
      variables[step.id] = { ...variables[step.id], ...outcome.variables };

      // A screenshot of every step (kept in memory; which ones leave the worker
      // is decided at the end, by the mode and whether the flow failed).
      if (options.screenshots.mode !== "off" && !isGone({ page: currentPage() })) {
        await capture({
          state,
          outcome,
          result,
          step,
          explicit: explicitShots,
          captured,
        });
      }
      stepResults.push(result);
      emit({ t: "step", result });

      if (!outcome.ok) {
        failure = {
          stepId: step.id,
          failureClass: outcome.failureClass ?? "transport",
          message: result.message ?? "The step failed.",
          transport: outcome.transport === true,
        };
        stoppedAt = index;
        break;
      }
      if (options.upToStep !== undefined && step.id === options.upToStep) {
        stoppedAt = index;
        break;
      }
    }
    // Steps after the stop point never ran.
    if (stoppedAt !== -1 && failure !== undefined) {
      for (const skipped of job.steps.slice(stoppedAt + 1)) {
        const result: StepResult = {
          id: skipped.id,
          type: skipped.type,
          status: "skipped",
          durationMs: 0,
          attempts: 1,
        };
        stepResults.push(result);
        emit({ t: "step", result });
      }
    }

    const page = currentPage();
    if (options.snapshot && !isGone({ page })) {
      try {
        const { elements, dropped } = await collectSnapshot({ page });
        snapshot = {
          url: page.url(),
          title: await withTimeout({ run: () => page.title(), ms: 1500, fallback: "" }),
          viewport: options.viewport,
          elements: elements.map((element) => ({ ...element, box: element.box })),
          dropped,
        };
      } catch {
        snapshot = undefined;
      }
    }
    if (!isGone({ page })) finalVitals = await readVitals({ page });
    const finalUrl = isGone({ page }) ? undefined : page.url();
    const finalTitle = isGone({ page })
      ? undefined
      : await withTimeout<string | undefined>({ run: () => page.title(), ms: 1500, fallback: undefined });

    const passed = failure === undefined;
    const screenshots = selectScreenshots({
      captured,
      results: stepResults,
      mode: options.screenshots.mode,
      maxBytesTotal: options.screenshots.maxBytesTotal,
      explicit: explicitShots,
    });
    const indexOf = new Map(screenshots.map((shot, index) => [shot.stepId, index]));
    for (const result of stepResults) {
      const at = indexOf.get(result.id);
      if (at !== undefined) result.screenshot = at;
    }
    emit({
      t: "final",
      passed,
      steps: stepResults,
      screenshots,
      ...(failure
        ? {
            ...(failure.stepId === undefined ? {} : { failedStepId: failure.stepId }),
            failureClass: failure.failureClass,
            message: failure.message,
          }
        : {}),
      transportFailure: failure?.transport === true,
      locatorFallbacksUsed: counters.fallbacksUsed,
      consoleErrors: counters.consoleErrors,
      failedRequests: counters.failedRequests,
      blockedRequests: counters.blocked,
      ...(finalUrl === undefined ? {} : { finalUrl }),
      ...(finalTitle === undefined ? {} : { finalTitle }),
      ...(lastStatus === undefined ? {} : { lastStatusCode: lastStatus }),
      vitals: finalVitals,
      ...(snapshot ? { snapshot } : {}),
      ...(browserVersion ? { browserVersion } : {}),
    });
    void total;
  } catch (error) {
    const message = messageOf(error);
    emit({
      t: "final",
      passed: false,
      steps: stepResults,
      screenshots: [],
      failureClass: "transport",
      message: message.split("\n").slice(0, 3).join(" ").slice(0, 600),
      transportFailure: true,
      locatorFallbacksUsed: counters.fallbacksUsed,
      consoleErrors: counters.consoleErrors,
      failedRequests: counters.failedRequests,
      blockedRequests: counters.blocked,
      vitals: {},
    });
  } finally {
    // The process exits next, which ends the browser with it; a hung close
    // must not keep the report from being read.
    await withTimeout({ run: async () => browser?.close(), ms: 5000, fallback: undefined });
  }
}

function isGone({ page }: { page: Page }): boolean {
  return page.isClosed();
}

async function capture({
  state,
  outcome,
  result,
  step,
  explicit,
  captured,
}: {
  state: RunState;
  outcome: StepOutcome;
  result: StepResult;
  step: RunnableStep;
  explicit: Set<string>;
  captured: Map<string, Screenshot>;
}): Promise<void> {
  const page = state.currentPage();
  const element =
    step.type === "screenshot" && step.target !== undefined
      ? toPlaywrightLocator({ page, spec: step.target })
      : undefined;
  const shot = await takeScreenshot({
    page,
    maskTargets: state.maskTargets,
    secretValues: state.secretValues,
    maxBytes: state.maxScreenshotBytes,
    ...(step.type === "screenshot" ? { fullPage: step.fullPage === true, element } : {}),
  });
  if (!shot) return;
  if (step.type === "screenshot") explicit.add(step.id);
  void outcome;
  captured.set(step.id, {
    stepId: step.id,
    mimeType: "image/jpeg",
    base64: shot.buffer.toString("base64"),
    byteLength: shot.buffer.length,
    width: shot.width,
    height: shot.height,
    ...(result.box ? { box: result.box } : {}),
    maskedElements: shot.maskedElements,
  });
}

await main();
// eslint-disable-next-line unicorn/no-process-exit -- worker entry point: exit explicitly so a lingering browser handle cannot keep the process alive
process.exit(0);
