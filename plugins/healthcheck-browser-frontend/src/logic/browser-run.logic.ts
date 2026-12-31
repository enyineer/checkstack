import { z } from "zod";
import { countLabel, type ResultEnvelope, type ResultSection } from "@checkstack/common";
import type { BrowserStep } from "@checkstack/healthcheck-browser-common";

/**
 * Reads what a browser flow run returned out of the shared result envelope:
 * the per-step trace, the per-step screenshots and (for the element picker)
 * the page snapshot. The collector stores them as captured sections of its
 * check item, so they arrive as body sections named `<itemId>:<field>`.
 * Everything is parsed defensively: a malformed section is dropped, never thrown.
 */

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

export const FAILURE_CLASS_LABELS: Record<string, string> = {
  locator_not_found: "Element not found",
  assertion: "Check failed",
  navigation_timeout: "Page did not load in time",
  script_error: "Script error",
  transport: "Browser could not run it",
};

const traceEntrySchema = z.object({
  id: z.string(),
  label: z.string().optional(),
  type: z.string(),
  status: z.enum(["passed", "failed", "skipped"]),
  durationMs: z.number(),
  attempts: z.number().optional(),
  failureClass: z.string().optional(),
  message: z.string().optional(),
  matchCount: z.number().optional(),
  box: boxSchema.optional(),
  locatorUsed: z.number().optional(),
  suggestions: z.array(suggestedLocatorSchema).optional(),
  variables: z.record(z.string(), z.string()).optional(),
  console: z.array(z.string()).optional(),
});
export type StepTraceEntry = z.infer<typeof traceEntrySchema>;

const snapshotElementSchema = z.object({
  role: z.string().optional(),
  name: z.string().optional(),
  label: z.string().optional(),
  testId: z.string().optional(),
  placeholder: z.string().optional(),
  text: z.string().optional(),
  tag: z.string(),
  box: boxSchema,
  locator: suggestedLocatorSchema,
  matches: z.number(),
});
export type SnapshotElement = z.infer<typeof snapshotElementSchema>;

const snapshotSchema = z.object({
  url: z.string(),
  title: z.string(),
  viewport: z.object({ width: z.number(), height: z.number() }),
  elements: z.array(snapshotElementSchema),
  dropped: z.number().optional(),
});
export type PageSnapshot = z.infer<typeof snapshotSchema>;

export interface StepScreenshot {
  /** The step the screenshot follows, when the label names one. */
  stepId?: string;
  label: string;
  /** `data:` URL of the image. */
  src: string;
  byteLength: number;
  /** Set when the run kept no picture for the step: why ("No screenshot: ..."). `src` is empty then. */
  omitted?: string;
}

export interface ParsedBrowserRun {
  trace: StepTraceEntry[];
  screenshots: StepScreenshot[];
  snapshot?: PageSnapshot;
}

function bodyText({ section }: { section: ResultSection | undefined }): string | undefined {
  return section && section.kind === "body" && section.binary !== true ? section.text : undefined;
}

function parseJson({ text }: { text: string | undefined }): unknown {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * The step number a screenshot caption starts with ("3. Click button"), found
 * in a section label such as `Screenshots · 3. Click button` (or
 * `Browser flow · Screenshots · 3. Click button` with several check items).
 */
export function captionOfLabel({ label }: { label: string }): string {
  const parts = label.split(" · ");
  const start = parts.findIndex((part) => /^\d+\.\s/.test(part));
  return start === -1 ? (parts.at(-1) ?? label) : parts.slice(start).join(" · ");
}

/** The index (0-based) a screenshot label like "3. Click button" names. */
export function stepIndexOfLabel({ label }: { label: string }): number | undefined {
  const match = /^(\d+)\.\s/.exec(label);
  if (!match) return undefined;
  const index = Number(match[1]) - 1;
  return index >= 0 ? index : undefined;
}

/**
 * The browser run of one check item inside a Test now result. Returns an empty
 * run when the envelope holds none of the item's captures.
 */
export function parseBrowserRun({
  envelope,
  itemId,
  steps,
}: {
  envelope: ResultEnvelope | undefined;
  itemId: string;
  steps: readonly BrowserStep[];
}): ParsedBrowserRun {
  const empty: ParsedBrowserRun = { trace: [], screenshots: [] };
  if (!envelope) return empty;
  const prefix = `${itemId}:`;
  const traceId = `${prefix}stepTrace`;
  const snapshotId = `${prefix}snapshot`;
  const shotPrefix = `${prefix}screenshots:`;

  const traceRaw = parseJson({
    text: bodyText({ section: envelope.sections.find((section) => section.id === traceId) }),
  });
  const trace: StepTraceEntry[] = [];
  if (Array.isArray(traceRaw)) {
    for (const entry of traceRaw) {
      const parsed = traceEntrySchema.safeParse(entry);
      if (parsed.success) trace.push(parsed.data);
    }
  }

  const snapshotParsed = snapshotSchema.safeParse(
    parseJson({
      text: bodyText({ section: envelope.sections.find((section) => section.id === snapshotId) }),
    }),
  );

  const screenshots: StepScreenshot[] = [];
  for (const section of envelope.sections) {
    if (
      section.kind !== "body" ||
      section.binary !== true ||
      !section.id.startsWith(shotPrefix) ||
      !section.contentType?.startsWith("image/")
    ) {
      continue;
    }
    const label = captionOfLabel({ label: section.label });
    const index = stepIndexOfLabel({ label });
    const stepId = index === undefined ? undefined : steps[index]?.id;
    screenshots.push({
      ...(stepId === undefined ? {} : { stepId }),
      label,
      src: `data:${section.contentType};base64,${section.text}`,
      byteLength: section.byteLength,
      ...(section.omitted === undefined ? {} : { omitted: section.omitted }),
    });
  }

  return {
    trace,
    screenshots,
    ...(snapshotParsed.success ? { snapshot: snapshotParsed.data } : {}),
  };
}

export type CardStatus = "passed" | "failed" | "skipped" | "notRun" | "running";

/** The badge status of a step: its trace entry, or "not run". */
export function cardStatus({
  entry,
  running,
}: {
  entry: StepTraceEntry | undefined;
  running: boolean;
}): CardStatus {
  if (running) return "running";
  return entry?.status ?? "notRun";
}

/** The trace entry of each step id. */
export function traceById({ trace }: { trace: readonly StepTraceEntry[] }): Map<string, StepTraceEntry> {
  return new Map(trace.map((entry) => [entry.id, entry]));
}

/** The picture of a screenshot, or undefined for a placeholder (a step whose screenshot was omitted). */
export function pictureOf({
  screenshot,
}: {
  screenshot: StepScreenshot | undefined;
}): StepScreenshot | undefined {
  return screenshot !== undefined && screenshot.omitted === undefined ? screenshot : undefined;
}

/** The screenshot taken after a step (the last one when several). */
export function screenshotOf({
  screenshots,
  stepId,
}: {
  screenshots: readonly StepScreenshot[];
  stepId: string;
}): StepScreenshot | undefined {
  return screenshots.findLast((shot) => shot.stepId === stepId);
}

/** Variable values of the last run, keyed step id then name (for completion examples). */
export function variableValues({
  trace,
}: {
  trace: readonly StepTraceEntry[];
}): Record<string, Record<string, string>> {
  const values: Record<string, Record<string, string>> = {};
  for (const entry of trace) {
    if (entry.variables) values[entry.id] = entry.variables;
  }
  return values;
}

/** "2 elements match", "No element matches", "1 element matches". */
export function describeMatchCount({ count }: { count: number }): string {
  if (count === 0) return "No element matches";
  return `${countLabel({ count, singular: "element" })} ${count === 1 ? "matches" : "match"}`;
}

/** Steps that act on an element and so change the page: their box is where the element WAS. */
const ACTING_STEP_TYPES: ReadonlySet<string> = new Set([
  "click",
  "dblclick",
  "fill",
  "select",
  "setChecked",
  "press",
  "hover",
]);

/**
 * Which screenshot an element box belongs on. A step's own screenshot is taken
 * AFTER it ran, but the worker measures an acting step's element before the
 * action (a click that navigates leaves no element to measure after), so the
 * box sits on the page BEFORE the step: the previous step's screenshot. A
 * failed step stopped before acting, and check, wait and read steps measure the
 * page as it stays: their own screenshot carries the box.
 */
export function outlineFrame({
  stepType,
  entry,
}: {
  stepType: string;
  entry: StepTraceEntry | undefined;
}): "before" | "own" {
  return entry?.status === "passed" && entry.box !== undefined && ACTING_STEP_TYPES.has(stepType)
    ? "before"
    : "own";
}
