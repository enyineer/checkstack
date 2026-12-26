import { z } from "zod";
import { countLabel, formatDuration, resolveRoute, requiredMessage } from "@checkstack/common";
import { editorSectionAnchor, type EditorIssue } from "@checkstack/ui";
import {
  TelemetrySignalSchema,
  telemetryRoutes,
  type SourceMode,
  type SourceTypeDescriptor,
  type TelemetrySignal,
} from "@checkstack/telemetry-common";
import {
  CHOOSE_STREAM_MESSAGE,
  isPullType,
  isPushType,
  isWebhookType,
  validateSourceEditor,
  type SourceEditorValues,
} from "./source-form.logic";
import {
  bindingsToArray,
  signalLabel,
} from "./binding-editor.logic";

/**
 * Pure rules of the full-page source editor (`SourceEditorPage`): which
 * sections it shows, what blocks the save (anchored at the field that fixes
 * it), the one-line section summaries, and the create/edit links with their
 * prefill. See `source-editor.logic.test.ts`.
 */

/** Anchor prefix of the source editor's sections. */
export const SOURCE_EDITOR_PREFIX = "source";

export type SourceEditorSectionId =
  | "type"
  | "basics"
  | "connection"
  | "streams"
  | "schedule"
  | "ownership";

/** DOM ids of the fields an issue jumps to. */
export const SOURCE_FIELD_IDS = {
  name: "source-name",
  config: "source-config",
  interval: "source-interval",
} as const;

/** The DOM id of a signal's stream picker (see `BindingEditor`). */
export function bindingFieldId(signal: TelemetrySignal): string {
  return `binding-${signal}`;
}

export function sourceSectionAnchor(section: SourceEditorSectionId): string {
  return editorSectionAnchor({ prefix: SOURCE_EDITOR_PREFIX, section });
}

/**
 * The editor's sections, in the order a user decides them: what kind of
 * source (create only; a source's type is fixed), what to call it, how to
 * reach it, where its data goes, how often Checkstack fetches it (pull types only), and
 * who owns it (create only). Until a type is picked only the type and the
 * name show: every other section depends on the type.
 */
export function sourceEditorSections({
  mode,
  descriptor,
}: {
  mode: "create" | "edit";
  descriptor: SourceTypeDescriptor | null;
}): Array<{ id: SourceEditorSectionId; title: string }> {
  const sections: Array<{ id: SourceEditorSectionId; title: string }> = [];
  if (mode === "create") sections.push({ id: "type", title: "Source type" });
  sections.push({ id: "basics", title: "Name" });
  if (!descriptor) return sections;
  sections.push(
    { id: "connection", title: "Connection" },
    { id: "streams", title: "Streams" },
  );
  if (isPullType(descriptor)) sections.push({ id: "schedule", title: "Schedule" });
  if (mode === "create") sections.push({ id: "ownership", title: "Ownership" });
  return sections;
}

/**
 * Everything that keeps the editor from saving, in page order. Each issue
 * anchors at the field that fixes it so the save bar can jump there. An owning
 * team is required when the caller may not create an un-owned source (the
 * server enforces this too; asking up front saves a failed round-trip).
 */
export function sourceEditorIssues({
  descriptor,
  values,
  configValid,
  ownerRequired = false,
  ownerTeamId = null,
}: {
  descriptor: SourceTypeDescriptor | null;
  values: SourceEditorValues;
  configValid: boolean;
  ownerRequired?: boolean;
  ownerTeamId?: string | null;
}): EditorIssue<SourceEditorSectionId>[] {
  if (!descriptor) {
    const issues: EditorIssue<SourceEditorSectionId>[] = [
      {
        section: "type",
        anchor: sourceSectionAnchor("type"),
        message: requiredMessage({ field: "source type", verb: "choose" }),
      },
    ];
    if (values.name.trim().length === 0) {
      issues.push({ section: "basics", anchor: SOURCE_FIELD_IDS.name, message: requiredMessage({ field: "name" }) });
    }
    return issues;
  }
  const errors = validateSourceEditor({ descriptor, values, configValid });
  const issues: EditorIssue<SourceEditorSectionId>[] = [];
  if (errors.name) {
    issues.push({ section: "basics", anchor: SOURCE_FIELD_IDS.name, message: requiredMessage({ field: "name" }) });
  }
  if (errors.config) {
    issues.push({
      section: "connection",
      anchor: SOURCE_FIELD_IDS.config,
      message: "Fix the connection settings.",
    });
  }
  if (errors.bindings) {
    const first = descriptor.signals[0];
    issues.push({
      section: "streams",
      anchor: first ? bindingFieldId(first) : sourceSectionAnchor("streams"),
      message: CHOOSE_STREAM_MESSAGE,
    });
  }
  if (errors.intervalSeconds) {
    issues.push({
      section: "schedule",
      anchor: SOURCE_FIELD_IDS.interval,
      message: `Choose ${descriptor.pull?.minIntervalSeconds ?? 1} seconds or more.`,
    });
  }
  if (ownerRequired && !ownerTeamId) {
    issues.push({
      section: "ownership",
      anchor: sourceSectionAnchor("ownership"),
      message: requiredMessage({ field: "owning team", verb: "choose" }),
    });
  }
  return issues;
}

/**
 * Who does the work, as the short label on a source type and in lists. Several
 * modes can share one label: the reader only needs to know which side to set up.
 */
const INGEST_LABELS: Record<SourceMode, string> = {
  pull: "Checkstack fetches it",
  webhook: "You send it",
  listener: "You send it",
  push: "You send it",
  derive: "Made from data you have",
};

/** The labels of a source type, each once. */
export function ingestModeLabels(descriptor: SourceTypeDescriptor): string[] {
  return [...new Set(descriptor.modes.map((mode) => INGEST_LABELS[mode]))];
}

/** How the source gets its data, as a sentence (the page's subtitle). */
export function ingestModeText(descriptor: SourceTypeDescriptor): string {
  if (isPushType(descriptor)) return "Your tools send data to Checkstack.";
  if (isWebhookType(descriptor)) return "A service sends data to an address of Checkstack.";
  if (isPullType(descriptor)) return "Checkstack fetches the data on a schedule.";
  if (descriptor.modes.includes("derive")) return "Checkstack makes this data from data it already has.";
  return "Your systems send data to Checkstack.";
}

/** Shown while a source sends to no stream at all. */
export const NO_STREAM_TEXT = "This source is not sent to any stream yet. Pick one below.";

/** Where one kind of data goes: "Metrics go to Prod metrics." */
export function streamSentence({
  signal,
  streamId,
  streamName,
}: {
  signal: TelemetrySignal;
  streamId: string | null | undefined;
  streamName?: string | null;
}): string {
  const label = signalLabel(signal);
  if (!streamId) return `${label} are not kept.`;
  return `${label} go to ${streamName ?? "a stream"}.`;
}

/** "Every 1 minute" / "Every 1 minute (default)" (the schedule summary). */
export function scheduleSummary({
  descriptor,
  intervalSeconds,
}: {
  descriptor: SourceTypeDescriptor;
  intervalSeconds: number | null;
}): string {
  const fallback = descriptor.pull?.defaultIntervalSeconds;
  const seconds = intervalSeconds ?? fallback;
  if (seconds === undefined) return "No schedule";
  const every = `Every ${formatDuration({ ms: seconds * 1000 })}`;
  return intervalSeconds === null || intervalSeconds === fallback
    ? `${every} (default)`
    : every;
}

/** The save bar's lines: what the save does, then what follows it. */
export function sourceSaveSummary({
  mode,
  descriptor,
  values,
}: {
  mode: "create" | "edit";
  descriptor: SourceTypeDescriptor | null;
  values: SourceEditorValues;
}): string[] {
  if (!descriptor) return []; // The save bar already says "Choose a source type first."
  const name = values.name.trim();
  const routed = bindingsToArray({ descriptor, selection: values.bindings }).length;
  const target =
    routed === 0
      ? "Pick a stream for its data first."
      : `Its data goes to ${countLabel({ count: routed, singular: "stream" })}.`;
  if (mode === "edit") return [`Saves ${name || "this source"}. ${target}`];
  const lines = [`Creates ${name || "the source"}. ${target}`];
  if (isPushType(descriptor)) lines.push("You then copy its token into your tool.");
  else if (isWebhookType(descriptor)) lines.push("You then copy its secret into the service.");
  return lines;
}

// ─── Links and prefill ──────────────────────────────────────────────────────

/** Query parameters of the create route. */
const PREFILL_KEYS = {
  signal: "signal",
  stream: "stream",
  type: "type",
  returnTo: "returnTo",
} as const;

/** What the create link can preset. */
export interface SourceEditorPrefill {
  /** With `streamId`: send this kind of data to that stream. */
  signal?: TelemetrySignal;
  streamId?: string;
  /** Preselect this source type (qualified id). */
  typeId?: string;
  /** Where to go after saving or cancelling (a same-origin path). */
  returnTo?: string;
}

/** A same-origin app path only: never another origin (`//host`, `https:`). */
function safeReturnPath(value: string | null): string | undefined {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return undefined;
  if (value.includes("\\")) return undefined;
  return value;
}

const optionalId = z.string().trim().min(1).max(200).optional();

/** Read the create route's prefill from its query string (invalid values drop). */
export function parseSourceEditorPrefill(search: URLSearchParams): SourceEditorPrefill {
  const signal = TelemetrySignalSchema.safeParse(search.get(PREFILL_KEYS.signal));
  const streamId = optionalId.safeParse(search.get(PREFILL_KEYS.stream) ?? undefined);
  const typeId = optionalId.safeParse(search.get(PREFILL_KEYS.type) ?? undefined);
  const returnTo = safeReturnPath(search.get(PREFILL_KEYS.returnTo));
  const prefill: SourceEditorPrefill = {};
  // A stream preset only means something together with its signal.
  if (signal.success && streamId.success && streamId.data) {
    prefill.signal = signal.data;
    prefill.streamId = streamId.data;
  } else if (signal.success) {
    prefill.signal = signal.data;
  }
  if (typeId.success && typeId.data) prefill.typeId = typeId.data;
  if (returnTo) prefill.returnTo = returnTo;
  return prefill;
}

function withQuery(path: string, params: URLSearchParams): string {
  const query = params.toString();
  return query === "" ? path : `${path}?${query}`;
}

/** The create link, with an optional stream preset and return path. */
export function sourceCreateHref(prefill: SourceEditorPrefill = {}): string {
  const params = new URLSearchParams();
  if (prefill.signal) params.set(PREFILL_KEYS.signal, prefill.signal);
  if (prefill.signal && prefill.streamId) params.set(PREFILL_KEYS.stream, prefill.streamId);
  if (prefill.typeId) params.set(PREFILL_KEYS.type, prefill.typeId);
  const returnTo = safeReturnPath(prefill.returnTo ?? null);
  if (returnTo) params.set(PREFILL_KEYS.returnTo, returnTo);
  return withQuery(resolveRoute(telemetryRoutes.routes.sourceCreate), params);
}

/** The edit link of one source, with an optional return path. */
export function sourceEditHref({
  sourceId,
  returnTo,
}: {
  sourceId: string;
  returnTo?: string;
}): string {
  const params = new URLSearchParams();
  const back = safeReturnPath(returnTo ?? null);
  if (back) params.set(PREFILL_KEYS.returnTo, back);
  return withQuery(resolveRoute(telemetryRoutes.routes.sourceEdit, { sourceId }), params);
}

/** Where the editor goes after a save or cancel: the caller's page, else the Sources list. */
export function sourceEditorExitPath({ returnTo }: { returnTo?: string }): string {
  return safeReturnPath(returnTo ?? null) ?? resolveRoute(telemetryRoutes.routes.sources);
}
