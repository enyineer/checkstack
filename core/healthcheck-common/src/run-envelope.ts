/**
 * Turn a stored health-check run into the shared `ResultEnvelope` the
 * `ResultViewer` renders. One builder for every surface (run detail, history
 * rows, Test now, AI), so a run reads the same everywhere: verdict and
 * deciding rule first, the transport stage on a transport failure, timings,
 * then each collector's result and its captured raw response.
 */
import {
  childJsonPath,
  RULE_VALUE_MAX,
  RuleOperatorSchema,
  transportStageSteps,
  type AssertableFieldDto,
  type ResultEnvelope,
  type ResultGroupOutcome,
  type ResultRuleOutcome,
  type ResultSection,
  type ResultVerdict,
} from "@checkstack/common";
import { z } from "zod";
import {
  AssertionOutcomeSchema,
  CollectorVerdictRecordSchema,
} from "./assertion-analytics";
import { ImageOmissionReasonSchema, IMAGE_OMISSION_MESSAGE_MAX, omissionTileText } from "./capture-images";
import { collectorErrorOf } from "./check-item-grade";
import {
  collectorItemLabels,
  explainRun,
  itemEntries,
  itemErrorText,
  resultFieldWords,
  orderedCollectorEntries,
  type EnvelopeCollectorInfo,
} from "./run-explanation";
import { TransportRecordSchema, transportDetail } from "./transport-words";
import { RUN_TIMING_PHASE_LABELS, RUN_TIMING_PHASE_ORDER } from "./schemas";

// ─── Captured raw response (stored in health_check_run_captures) ───────────

export const CaptureSectionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("body"),
    field: z.string(),
    text: z.string(),
    /** Real size of the value in bytes (UTF-8), before the cap. */
    byteLength: z.number().int().nonnegative(),
    /** Set when the stored text was cut at this byte count. */
    truncatedAt: z.number().int().nonnegative().optional(),
    contentType: z.string().optional(),
  }),
  z.object({
    kind: z.literal("headers"),
    field: z.string(),
    entries: z.array(z.tuple([z.string(), z.string()])),
    masked: z.array(z.string()),
  }),
  z.object({
    kind: z.literal("image"),
    field: z.string(),
    /** What the picture shows (e.g. the step it was taken after). */
    label: z.string().max(200),
    mimeType: z.enum(["image/jpeg", "image/png"]),
    /** The encoded image, base64. */
    base64: z.string(),
    /** Size of the encoded image in bytes. */
    byteLength: z.number().int().nonnegative(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  }),
  z.object({
    kind: z.literal("imageOmitted"),
    field: z.string(),
    /** What the missing picture would have shown (e.g. the step it follows). */
    label: z.string().max(200),
    reason: ImageOmissionReasonSchema,
    /** Why, as a sentence ("larger than the 150 KB limit"). */
    message: z.string().max(IMAGE_OMISSION_MESSAGE_MAX),
  }),
]);
export type CaptureSection = z.infer<typeof CaptureSectionSchema>;

export const CollectorCaptureSchema = z.object({
  sections: z.array(CaptureSectionSchema),
});
export type CollectorCapture = z.infer<typeof CollectorCaptureSchema>;

/** A run's captures, keyed by collector entry id. */
export const RunCapturesSchema = z.record(z.string(), CollectorCaptureSchema);
export type RunCaptures = z.infer<typeof RunCapturesSchema>;

// ─── Run -> envelope ────────────────────────────────────────────────────────

/** Longest section / item label an envelope carries (its schema's cap). */
const MAX_SECTION_LABEL_CHARS = 100;

function clipLabel(label: string): string {
  return label.length > MAX_SECTION_LABEL_CHARS
    ? `${label.slice(0, MAX_SECTION_LABEL_CHARS - 1)}…`
    : label;
}

export type { EnvelopeCollectorInfo } from "./run-explanation";

const RunShapeSchema = z.object({
  status: z.enum(["healthy", "degraded", "unhealthy"]),
  latencyMs: z.number().optional(),
  message: z.string().optional(),
  metadata: z
    .object({
      connected: z.boolean().optional(),
      error: z.string().optional(),
      timings: z.record(z.string(), z.number().optional()).optional(),
      collectors: z.record(z.string(), z.unknown()).optional(),
      transport: TransportRecordSchema.optional(),
    })
    .optional(),
});

/** Section id of a collector's result fields. */
export function collectorSectionId(entryId: string): string {
  return entryId;
}

/** Section id of a captured raw field (`body`, `headers`) of a collector. */
export function captureSectionId({
  entryId,
  field,
}: {
  entryId: string;
  field: string;
}): string {
  return `${entryId}:${field}`;
}

function verdictOf({
  status,
  transportFailed,
}: {
  status: "healthy" | "degraded" | "unhealthy";
  transportFailed: boolean;
}): ResultVerdict {
  if (transportFailed) return "transportFailure";
  if (status === "healthy") return "passed";
  return status === "degraded" ? "degraded" : "failed";
}

/**
 * The configured value with its JSON type restored (outcomes store it as
 * text), so a rule reads "less than 400", not "less than \"400\"". Outcomes
 * recorded before `valueType` existed keep the text. A text beyond the limit of a
 * rule, which only a rule stored by 0.x has, is cut to it.
 */
export function typedRuleValue({
  value,
  valueType,
}: {
  value: string | undefined;
  valueType: "number" | "boolean" | "string" | undefined;
}): string | number | boolean | undefined {
  if (value === undefined) return undefined;
  if (valueType === "number") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : value;
  }
  if (valueType === "boolean") return value === "true" ? true : value === "false" ? false : value;
  return value.slice(0, RULE_VALUE_MAX);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The visible result fields of a stored collector entry (no `_` annotations). */
export function visibleCollectorFields(
  stored: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(stored).filter(([key]) => !key.startsWith("_")),
  );
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** An item's result as shown: its stored fields, with texts that name keys said in words. */
function valuesInWords({
  raw,
  info,
}: {
  raw: Record<string, unknown>;
  info: EnvelopeCollectorInfo | undefined;
}): Record<string, unknown> {
  const values = visibleCollectorFields(raw);
  for (const { field, jsonPath, value } of info?.fields ?? []) {
    if (value !== undefined && jsonPath === undefined && field in values) values[field] = value;
  }
  return values;
}

/**
 * Build the envelope of a stored run. Tolerates every stored run version:
 * pre-v2 outcomes (no ids) get positional ids, a run without a transport
 * record falls back to `metadata.connected`.
 */
export function runToResultEnvelope({
  run,
  at,
  location,
  environment,
  collectors = [],
  captures,
  target,
  valuesAsReceived = false,
}: {
  /** The run's stored `result` (status, message, metadata). */
  run: unknown;
  at?: string;
  location?: { id?: string; label: string };
  environment?: { id: string; label: string };
  collectors?: ReadonlyArray<EnvelopeCollectorInfo>;
  captures?: RunCaptures;
  /** Where the check connects to: "orders-db:5432". */
  target?: string;
  /**
   * Keep every value exactly as the check returned it: for a test, whose rules
   * are graded again on these values while they are being written.
   */
  valuesAsReceived?: boolean;
}): ResultEnvelope {
  const parsed = RunShapeSchema.safeParse(run);
  const shape = parsed.success ? parsed.data : { status: "unhealthy" as const };
  const metadata = shape.metadata ?? {};
  const transport = metadata.transport;
  const transportFailed =
    transport !== undefined || (metadata.connected === false && shape.status !== "healthy");

  // The headline names the check item and the rule in field labels.
  const explained = explainRun({ run, collectors, ...(target ? { target } : {}) });
  const summary = explained.headline ?? shape.message ?? "All rules passed";
  const itemById = new Map(explained.items.map((item) => [item.entryId, item]));
  const ruleTextById = new Map(explained.rules.map((rule) => [`${rule.itemId}|${rule.ruleId}`, rule]));

  const infoById = new Map(collectors.map((info) => [info.entryId, info]));
  const storedEntries = orderedCollectorEntries({ run, collectors });
  const itemLabels = collectorItemLabels({ entries: itemEntries(storedEntries), collectors });
  // With several check items, a captured section says whose it is.
  const severalItems = storedEntries.length > 1;
  const sections: ResultSection[] = [];
  const rules: ResultRuleOutcome[] = [];
  const groups: ResultGroupOutcome[] = [];
  const decidedBy: string[] = [];
  const itemErrors: NonNullable<ResultEnvelope["itemErrors"]> = [];
  const assertable: Array<AssertableFieldDto & { sectionId?: string }> = [];

  for (const [entryId, raw] of storedEntries) {
    if (!isRecord(raw)) continue;
    const info = infoById.get(entryId);
    const label = clipLabel(
      itemLabels.get(entryId) ??
        info?.label ??
        (typeof raw._collectorId === "string" ? raw._collectorId : entryId),
    );
    const sectionId = collectorSectionId(entryId);
    sections.push({ kind: "value", id: sectionId, label, value: valuesAsReceived ? visibleCollectorFields(raw) : valuesInWords({ raw, info }) });
    const collectorError = collectorErrorOf(raw);
    if (collectorError !== undefined) {
      itemErrors.push({
        itemId: entryId,
        itemLabel: label,
        ...(info?.instanceNoun ? { itemNoun: info.instanceNoun.plural } : {}),
        message: (itemErrorText(itemById.get(entryId) ?? {}) || collectorError).slice(0, 2000),
      });
    }

    const capture = captures?.[entryId];
    let imageCount = 0;
    for (const section of capture?.sections ?? []) {
      const id = captureSectionId({ entryId, field: section.field });
      const ownLabel =
        info?.contract?.assertable.find((field) => field.field === section.field)?.label ??
        section.field;
      const fieldLabel = clipLabel(severalItems ? `${label} · ${ownLabel}` : ownLabel);
      switch (section.kind) {
        case "body": {
          sections.push({
            kind: "body",
            id,
            label: fieldLabel,
            text: section.text,
            byteLength: section.byteLength,
            ...(section.truncatedAt === undefined ? {} : { truncatedAt: section.truncatedAt }),
            ...(section.contentType ? { contentType: section.contentType } : {}),
          });
          break;
        }
        case "image": {
          // The result viewer shows binary bodies as a download-sized placeholder;
          // the bytes ride in `text` as base64 with the image content type.
          sections.push({
            kind: "body",
            // A short id (the schema caps it at 100): the picture's caption can be
            // 200 characters, so it rides in the label, never in the id.
            id: `${id}:${imageCount++}`,
            label: clipLabel(`${fieldLabel} · ${section.label}`),
            text: section.base64,
            byteLength: section.byteLength,
            contentType: section.mimeType,
            binary: true,
          });
          break;
        }
        case "imageOmitted": {
          // A placeholder in the strip: same slot as the picture, an explanation
          // instead of bytes, so a missing screenshot is never silent.
          sections.push({
            kind: "body",
            id: `${id}:${imageCount++}`,
            label: clipLabel(`${fieldLabel} · ${section.label}`),
            text: "",
            byteLength: 0,
            contentType: "image/jpeg",
            binary: true,
            omitted: omissionTileText({ message: section.message }),
          });
          break;
        }
        case "headers": {
          sections.push({
            kind: "headers",
            id,
            label: fieldLabel,
            entries: section.entries,
            masked: section.masked,
          });
          break;
        }
      }
    }

    for (const field of info?.contract?.assertable ?? []) {
      const captured = capture?.sections.some((section) => section.field === field.field);
      assertable.push({
        ...field,
        sectionId: captured ? captureSectionId({ entryId, field: field.field }) : sectionId,
      });
    }

    // Fields only this item's settings can name ("Check out: status code").
    for (const words of info?.fields ?? []) {
      if (words.jsonPath !== undefined || !(words.field in raw)) continue;
      if (info?.contract?.assertable.some((field) => field.field === words.field)) continue;
      const kind = typeof raw[words.field];
      assertable.push({
        field: words.field,
        symptom: "had an unexpected value",
        label: words.part ? `${words.part}: ${lowerFirst(words.label)}` : words.label,
        kind: words.unit === "ms" ? "duration" : kind === "number" || kind === "boolean" ? kind : "string",
        ...(words.unit ? { unit: words.unit } : {}),
        sectionId,
      });
    }

    const outcomes = Array.isArray(raw._assertions) ? raw._assertions : [];
    for (const [index, candidate] of outcomes.entries()) {
      const outcome = AssertionOutcomeSchema.safeParse(candidate);
      if (!outcome.success) continue;
      const operator = RuleOperatorSchema.safeParse(outcome.data.operator);
      if (!operator.success) continue;
      const data = outcome.data;
      const sourceField = data.field.endsWith(".$") ? data.field.slice(0, -2) : data.field;
      const capturedSource = capture?.sections.some((section) => section.field === sourceField);
      // Every rule jumps somewhere: into the captured body at its path, else
      // to its field in the item's own section (so a click on a rule always
      // selects the item it belongs to).
      const location =
        data.jsonPath && capturedSource
          ? {
              sectionId: captureSectionId({ entryId, field: sourceField }),
              path: data.actualPath ?? data.jsonPath,
            }
          : { sectionId, path: childJsonPath({ parent: "$", key: sourceField }) };
      const own = resultFieldWords({
        fields: info?.fields,
        field: sourceField,
        ...(data.jsonPath ? { jsonPath: data.jsonPath } : {}),
      });
      const declared =
        own ?? info?.contract?.assertable.find((field) => field.field === sourceField);
      const ruleId = data.ruleId ?? `${entryId}#${index}`;
      const text = ruleTextById.get(`${entryId}|${ruleId}`);
      // Named by its part, the label is complete: path and match are in it.
      const fieldLabel = own?.part ? text?.fieldLabel : declared?.label;
      const message = own?.part && text ? text.text : data.message;
      const value = typedRuleValue({ value: data.value, valueType: data.valueType });
      rules.push({
        ruleId,
        ...(data.groupId ? { groupId: data.groupId } : {}),
        field: sourceField,
        ...(data.jsonPath && !own?.part ? { jsonPath: data.jsonPath } : {}),
        operator: operator.data,
        ...(value === undefined ? {} : { value }),
        state: data.state ?? (data.passed ? "pass" : "fail"),
        ...(data.reason ? { reason: data.reason } : {}),
        ...(data.actual === undefined ? {} : { actual: data.actual }),
        ...(data.actualType ? { actualType: data.actualType } : {}),
        ...(location ? { location } : {}),
        ...(message ? { message } : {}),
        ...(fieldLabel ? { label: fieldLabel } : {}),
        ...(declared?.unit ? { unit: declared.unit } : {}),
        ...(data.match && !own?.part ? { match: data.match } : {}),
        ...(data.index === undefined || own?.part ? {} : { index: data.index }),
        itemId: entryId,
        itemLabel: label,
        ...(data.severity ? { severity: data.severity } : {}),
        ...(data.derived ? { derived: true } : {}),
      });
    }

    const verdictRecord = CollectorVerdictRecordSchema.safeParse(raw._verdict);
    if (verdictRecord.success) {
      for (const group of verdictRecord.data.groups) groups.push({ ...group, itemId: entryId });
      decidedBy.push(...verdictRecord.data.decidedBy);
    } else if (typeof raw._assertionFailed === "string") {
      const failing = rules.find((rule) => rule.itemId === entryId && rule.state === "fail");
      if (failing) decidedBy.push(failing.ruleId);
    }
  }

  const phases = RUN_TIMING_PHASE_ORDER.flatMap((key) => {
    const ms = metadata.timings?.[key];
    return typeof ms === "number" ? [{ id: key, label: RUN_TIMING_PHASE_LABELS[key], ms }] : [];
  });

  // A check item without a result means the run could not complete, as in the
  // run list and its filter. A test keeps "failed": its other items are graded.
  const itemUnfinished = !valuesAsReceived && shape.status !== "healthy" && itemErrors.length > 0;

  return {
    verdict: verdictOf({ status: shape.status, transportFailed: transportFailed || itemUnfinished }),
    summary: summary.slice(0, 2000),
    ...(shape.latencyMs === undefined ? {} : { durationMs: shape.latencyMs }),
    ...(at ? { at } : {}),
    ...(location ? { location } : {}),
    ...(environment ? { environment } : {}),
    ...(transport
      ? {
          stage: transportStageSteps({
            failedAt: transport.stage,
            rawError: transportDetail({
              message: transport.message ?? metadata.error,
              sentence: summary,
            }),
          }),
        }
      : {}),
    ...(phases.length > 0
      ? { timings: { phases, ...(shape.latencyMs === undefined ? {} : { totalMs: shape.latencyMs }) } }
      : {}),
    sections,
    ...(rules.length > 0 ? { rules } : {}),
    ...(groups.length > 0 ? { groups } : {}),
    ...(decidedBy.length > 0 ? { decidedBy } : {}),
    ...(itemErrors.length > 0 ? { itemErrors, itemCount: storedEntries.length } : {}),
    ...(assertable.length > 0 ? { assertable } : {}),
  };
}
