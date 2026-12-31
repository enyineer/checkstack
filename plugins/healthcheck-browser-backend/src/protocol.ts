import { z } from "zod";
import { browserStepSchema } from "@checkstack/healthcheck-browser-common";

/**
 * The line protocol between the host (the collector) and the browser worker
 * that runs INSIDE the sandbox.
 *
 * Host to worker: ONE JSON line on stdin, a {@link workerJobSchema}.
 * Worker to host: lines on stdout, each `@@CSB@@ <json>` (a {@link workerEventSchema}).
 * Anything else the worker prints (a script's console, Chromium noise) is not
 * protocol and is ignored by the host.
 *
 * The worker validates nothing with zod (it imports no workspace package, so
 * the sandbox needs to bind nothing but Playwright and this plugin's worker
 * directory). The host validates both directions with these schemas.
 */

export { EVENT_PREFIX } from "./worker/constants";
import { EVENT_PREFIX } from "./worker/constants";

/** Failure classes a run can report (`failureClass` metric). */
export const FAILURE_CLASSES = [
  "locator_not_found",
  "assertion",
  "navigation_timeout",
  "script_error",
  "transport",
] as const;
export type FailureClass = (typeof FAILURE_CLASSES)[number];

export const SCREENSHOT_MODES = ["off", "failure", "all"] as const;
export type ScreenshotMode = (typeof SCREENSHOT_MODES)[number];

/**
 * Why a step has no screenshot. A missing screenshot is never silent: the
 * worker records the reason and the run viewer shows "No screenshot: <message>".
 */
export const SCREENSHOT_OMISSION_REASONS = [
  "too-large",
  "capture-failed",
  "over-run-budget",
  "page-closed",
] as const;
export type ScreenshotOmissionReason = (typeof SCREENSHOT_OMISSION_REASONS)[number];

export const screenshotOmissionSchema = z.object({
  reason: z.enum(SCREENSHOT_OMISSION_REASONS),
  /** A sentence for the viewer, e.g. "larger than the 180 KB limit". */
  message: z.string().max(300),
});
export type ScreenshotOmission = z.infer<typeof screenshotOmissionSchema>;

export const viewportSchema = z.object({
  width: z.number().int().min(200).max(3840),
  height: z.number().int().min(200).max(2160),
});

export const workerOptionsSchema = z.object({
  viewport: viewportSchema,
  deviceScaleFactor: z.number().min(1).max(3).default(1),
  isMobile: z.boolean().default(false),
  hasTouch: z.boolean().default(false),
  userAgent: z.string().max(500).optional(),
  locale: z.string().max(35).optional(),
  timezoneId: z.string().max(64).optional(),
  colorScheme: z.enum(["light", "dark"]).optional(),
  /** Hostnames (and `*.suffix` patterns) requests to which are aborted. */
  blockedDomains: z.array(z.string().max(253)).max(500).default([]),
  /** The only hosts a page may be opened from. Empty allows every host. */
  allowedHosts: z.array(z.string().max(253)).max(50).default([]),
  /** Default per-step timeout when a step sets none. */
  stepTimeoutMs: z.number().int().min(100).max(300_000),
  /** One wall-clock budget for the whole flow (the worker stops itself at it). */
  budgetMs: z.number().int().min(1000).max(900_000),
  proxy: z
    .object({
      server: z.string().max(2000),
      username: z.string().max(500).optional(),
      password: z.string().max(2000).optional(),
    })
    .optional(),
  screenshots: z.object({
    mode: z.enum(SCREENSHOT_MODES),
    /** Largest accepted screenshot, in bytes (JPEG, quality lowered until it fits). */
    maxBytesEach: z.number().int().min(10_000).max(2_000_000),
    /** Largest total of emitted screenshots, in bytes. */
    maxBytesTotal: z.number().int().min(10_000).max(10_000_000),
    /** Most screenshots a run emits; steps beyond it are recorded as omitted. */
    maxCount: z.number().int().min(1).max(100),
  }),
  /** Stop after this step and take an element snapshot (editor picker). */
  upToStep: z.string().max(64).optional(),
  snapshot: z.boolean().default(false),
});
export type WorkerOptions = z.infer<typeof workerOptionsSchema>;
export type WorkerOptionsInput = z.input<typeof workerOptionsSchema>;

export const workerJobSchema = z.object({
  executablePath: z.string().min(1).max(1000),
  /** PEM certificates Chromium must trust in addition to the system roots. */
  caCertificates: z.array(z.string().max(20_000)).max(100).default([]),
  steps: z.array(browserStepSchema).min(1).max(100),
  /** Secret NAME to value, for `${{ env.NAME }}`. Never logged. */
  secrets: z.record(z.string(), z.string()).default({}),
  options: workerOptionsSchema,
});
export type WorkerJob = z.infer<typeof workerJobSchema>;

export const boxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});
export type Box = z.infer<typeof boxSchema>;

export const suggestedLocatorSchema = z.object({
  role: z.string().optional(),
  name: z.string().optional(),
  exact: z.boolean().optional(),
  label: z.string().optional(),
  testId: z.string().optional(),
  placeholder: z.string().optional(),
  text: z.string().optional(),
  css: z.string().optional(),
});
export type SuggestedLocator = z.infer<typeof suggestedLocatorSchema>;

export const stepStatusSchema = z.enum(["passed", "failed", "skipped"]);

export const stepResultSchema = z.object({
  id: z.string(),
  type: z.string(),
  status: stepStatusSchema,
  durationMs: z.number(),
  /** How many times the step ran (1 = no retry). */
  attempts: z.number().int().min(1).default(1),
  failureClass: z.enum(FAILURE_CLASSES).optional(),
  /** Short human message (secrets masked by the host). */
  message: z.string().optional(),
  /** Elements the (used) locator matched at the time of the step. */
  matchCount: z.number().int().min(0).optional(),
  /** The box of the matched element, in viewport coordinates of the screenshot. */
  box: boxSchema.optional(),
  /** Index into the target's fallback chain that matched (0 = the primary). */
  locatorUsed: z.number().int().min(0).optional(),
  /** Up to 3 alternative locators when the target did not match. */
  suggestions: z.array(suggestedLocatorSchema).max(3).optional(),
  /** Values the step exported (`extract`, `script`), masked. */
  variables: z.record(z.string(), z.string()).optional(),
  /** Console lines a script step wrote (capped). */
  console: z.array(z.string()).max(100).optional(),
  /** Index into the run's screenshots, when one was kept. */
  screenshot: z.number().int().min(0).optional(),
  /** Why this step has no screenshot, when the run was meant to keep one. */
  screenshotOmitted: screenshotOmissionSchema.optional(),
});
export type StepResult = z.infer<typeof stepResultSchema>;

export const screenshotSchema = z.object({
  stepId: z.string(),
  mimeType: z.literal("image/jpeg"),
  base64: z.string(),
  byteLength: z.number().int().min(0),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  /** Element boxes mask nothing: they only frame the matched element. */
  box: boxSchema.optional(),
  /** Elements painted over because they held a secret. */
  maskedElements: z.number().int().min(0).default(0),
});
export type Screenshot = z.infer<typeof screenshotSchema>;

export const snapshotElementSchema = z.object({
  role: z.string().optional(),
  name: z.string().optional(),
  label: z.string().optional(),
  testId: z.string().optional(),
  placeholder: z.string().optional(),
  text: z.string().optional(),
  tag: z.string(),
  box: boxSchema,
  /** The best locator for this element, as the structured model writes it. */
  locator: suggestedLocatorSchema,
  /** How many elements `locator` matches on the page (1 = unique). */
  matches: z.number().int().min(0),
});
export type SnapshotElement = z.infer<typeof snapshotElementSchema>;

export const snapshotSchema = z.object({
  url: z.string(),
  title: z.string(),
  viewport: viewportSchema,
  elements: z.array(snapshotElementSchema).max(400),
  /** Number of elements dropped to fit the cap. */
  dropped: z.number().int().min(0).default(0),
});
export type Snapshot = z.infer<typeof snapshotSchema>;

export const vitalsSchema = z.object({
  lcpMs: z.number().optional(),
  cls: z.number().optional(),
  ttfbMs: z.number().optional(),
});
export type Vitals = z.infer<typeof vitalsSchema>;

export const finalEventSchema = z.object({
  t: z.literal("final"),
  /** The flow finished with every step passed. */
  passed: z.boolean(),
  steps: z.array(stepResultSchema),
  screenshots: z.array(screenshotSchema),
  failedStepId: z.string().optional(),
  failureClass: z.enum(FAILURE_CLASSES).optional(),
  /** The failure means the probe could not complete (a transport failure). */
  transportFailure: z.boolean().default(false),
  /** Message of the failure that ended the run. */
  message: z.string().optional(),
  locatorFallbacksUsed: z.number().int().min(0),
  consoleErrors: z.number().int().min(0),
  failedRequests: z.number().int().min(0),
  blockedRequests: z.number().int().min(0),
  finalUrl: z.string().optional(),
  finalTitle: z.string().optional(),
  /** Status code of the last main-document navigation, when one happened. */
  lastStatusCode: z.number().int().optional(),
  vitals: vitalsSchema,
  snapshot: snapshotSchema.optional(),
  browserVersion: z.string().optional(),
});
export type FinalEvent = z.infer<typeof finalEventSchema>;

export const workerEventSchema = z.discriminatedUnion("t", [
  z.object({ t: z.literal("launched"), browserVersion: z.string().optional() }),
  z.object({ t: z.literal("stepStart"), id: z.string(), type: z.string() }),
  z.object({ t: z.literal("step"), result: stepResultSchema }),
  finalEventSchema,
]);
export type WorkerEvent = z.infer<typeof workerEventSchema>;

/** Parse one stdout line into an event, or `undefined` when it is not protocol. */
export function parseWorkerLine({
  line,
}: {
  line: string;
}): WorkerEvent | undefined {
  if (!line.startsWith(EVENT_PREFIX)) return undefined;
  let json: unknown;
  try {
    json = JSON.parse(line.slice(EVENT_PREFIX.length));
  } catch {
    return undefined;
  }
  const parsed = workerEventSchema.safeParse(json);
  return parsed.success ? parsed.data : undefined;
}
