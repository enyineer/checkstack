import { resolveRoute, countLabel } from "@checkstack/common";
import {
  IncidentHealthOverrideEnum,
  IncidentSeverityEnum,
  incidentRoutes,
  incidentSeverityLabel,
  type IncidentHealthOverride,
  type IncidentSeverity,
} from "@checkstack/incident-common";
import type { EditorIssue } from "@checkstack/ui";
import { deriveIncidentFieldErrors } from "../utils/incident.logic";

/**
 * Pure helpers of the full-page incident editor (`/incidents/new` and
 * `/incidents/:incidentId/edit`): the draft, its baseline and dirty check, the
 * save blockers, the save bar summary and the create link with its prefill.
 */

/** The editor's sections, in the order a responder decides them. */
export type IncidentEditorSectionId =
  | "what"
  | "systems"
  | "notifications"
  | "ownership";

/** DOM ids of the fields a blocker jumps to. */
export const INCIDENT_EDITOR_ANCHORS = {
  title: "incident-title",
  systems: "incident-systems",
} as const;

/** "none" is the sentinel for "leave the measured health alone". */
export type IncidentHealthChoice = IncidentHealthOverride | "none";

/** Everything the editor saves in one go. */
export interface IncidentDraft {
  title: string;
  description: string;
  severity: IncidentSeverity;
  healthOverride: IncidentHealthChoice;
  systemIds: string[];
  suppressNotifications: boolean;
  /** Create only: the owning team (null = none picked). */
  ownerTeamId: string | null;
}

/**
 * A draft to open the CREATE editor with: a system's "Report incident"
 * pre-selects the system; "Open incident" on a problem pre-fills title,
 * severity and systems and links the problem on create.
 */
export interface IncidentCreatePreset {
  title?: string;
  severity?: IncidentSeverity;
  systemIds?: string[];
  /**
   * Problems the incident is opened from. The server checks the caller can
   * read each, links them and names them only in an INTERNAL update.
   */
  fromProblemIds?: string[];
}

/** The draft of the create editor, seeded from its preset. */
export function createDraftFromPreset({
  preset,
}: {
  preset: IncidentCreatePreset;
}): IncidentDraft {
  return {
    title: preset.title ?? "",
    description: "",
    severity: preset.severity ?? "major",
    healthOverride: "none",
    systemIds: [...(preset.systemIds ?? [])],
    suppressNotifications: false,
    ownerTeamId: null,
  };
}

/** The draft of the edit editor, seeded from the saved incident. */
export function editDraftFromIncident({
  incident,
}: {
  incident: {
    title: string;
    description?: string | null;
    severity: IncidentSeverity;
    healthOverride?: IncidentHealthOverride | null;
    systemIds: string[];
    suppressNotifications: boolean;
  };
}): IncidentDraft {
  return {
    title: incident.title,
    description: incident.description ?? "",
    severity: incident.severity,
    healthOverride: incident.healthOverride ?? "none",
    systemIds: [...incident.systemIds],
    suppressNotifications: incident.suppressNotifications,
    ownerTeamId: null,
  };
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  const left = a.toSorted();
  const right = b.toSorted();
  return left.length === right.length && left.every((id, i) => id === right[i]);
}

/**
 * Whether the draft holds anything the user would lose by leaving. The
 * baseline is what the editor opened with (the saved incident, or the create
 * preset), so a pre-filled create page is NOT dirty the moment it opens.
 * Whitespace-only edits to the text fields do not count.
 */
export function isIncidentDraftDirty({
  baseline,
  draft,
}: {
  baseline: IncidentDraft;
  draft: IncidentDraft;
}): boolean {
  return (
    draft.title.trim() !== baseline.title.trim() ||
    draft.description.trim() !== baseline.description.trim() ||
    draft.severity !== baseline.severity ||
    draft.healthOverride !== baseline.healthOverride ||
    draft.suppressNotifications !== baseline.suppressNotifications ||
    draft.ownerTeamId !== baseline.ownerTeamId ||
    !sameIds(draft.systemIds, baseline.systemIds)
  );
}

/**
 * What blocks the save, one entry per field, in page order. Each issue names
 * the field's DOM id so the save bar's jump lands on it.
 */
export function incidentEditorIssues({
  draft,
}: {
  draft: Pick<IncidentDraft, "title" | "systemIds">;
}): EditorIssue<IncidentEditorSectionId>[] {
  const errors = deriveIncidentFieldErrors({
    title: draft.title,
    selectedSystemCount: draft.systemIds.length,
  });
  const issues: EditorIssue<IncidentEditorSectionId>[] = [];
  if (errors.title) {
    issues.push({
      section: "what",
      anchor: INCIDENT_EDITOR_ANCHORS.title,
      message: errors.title,
    });
  }
  if (errors.systems) {
    issues.push({
      section: "systems",
      anchor: INCIDENT_EDITOR_ANCHORS.systems,
      message: errors.systems,
    });
  }
  return issues;
}

const HEALTH_WORD: Record<IncidentHealthOverride, string> = {
  degraded: "degraded",
  unhealthy: "down",
};

function systemsPhrase(count: number): string {
  return countLabel({ count, singular: "system" });
}

/**
 * One line for the collapsed "What happened" section: "Major: <title>", or
 * "Major incident, no title yet" until a title is typed.
 */
export function whatSectionSummary({
  severityLabel,
  title,
}: {
  severityLabel: string;
  title: string;
}): string {
  const trimmed = title.trim();
  return trimmed
    ? `${severityLabel}: ${trimmed}`
    : `${severityLabel} incident, no title yet`;
}

/** One line for the collapsed "Affected systems" section. */
export function systemsSectionSummary({
  systemCount,
  healthOverride,
}: {
  systemCount: number;
  healthOverride: IncidentHealthChoice;
}): string {
  if (systemCount === 0) return "No systems selected";
  const base = systemsPhrase(systemCount);
  return healthOverride === "none"
    ? `${base}, health as measured`
    : `${base}, shown as ${HEALTH_WORD[healthOverride]}`;
}

/** What the save will do, one line each (the save bar's summary). */
export function incidentSaveSummary({
  mode,
  draft,
  fromProblemCount,
}: {
  mode: "create" | "edit";
  draft: IncidentDraft;
  fromProblemCount: number;
}): string[] {
  const severity = incidentSeverityLabel({ severity: draft.severity });
  // Until a system is chosen there is nothing to say about systems.
  const count = draft.systemIds.length;
  const systems = systemsPhrase(count);
  const kind = severity.toLowerCase();
  const article = /^[aeiou]/.test(kind) ? "an" : "a";
  const lines = [
    mode === "create"
      ? `Reports ${article} ${kind} incident${count > 0 ? ` affecting ${systems}` : ""}.`
      : `Saves the incident as ${kind}${count > 0 ? `, affecting ${systems}` : ""}.`,
  ];
  if (draft.healthOverride !== "none") {
    lines.push(
      `Shows the systems as ${HEALTH_WORD[draft.healthOverride]} until it is resolved.`,
    );
  }
  if (draft.suppressNotifications) {
    lines.push("Alerts about the systems are held back while it is open.");
  }
  if (fromProblemCount > 0) {
    lines.push(
      fromProblemCount === 1
        ? "Links the problem it was opened from."
        : `Links the ${countLabel({ count: fromProblemCount, singular: "problem" })} it was opened from.`,
    );
  }
  return lines;
}

/** The mutation input of a create. */
export function createIncidentInput({
  draft,
  fromProblemIds,
}: {
  draft: IncidentDraft;
  fromProblemIds: readonly string[];
}) {
  return {
    title: draft.title.trim(),
    description: draft.description,
    severity: draft.severity,
    healthOverride: draft.healthOverride === "none" ? null : draft.healthOverride,
    suppressNotifications: draft.suppressNotifications,
    systemIds: [...draft.systemIds],
    teamId: draft.ownerTeamId ?? undefined,
    fromProblemIds: fromProblemIds.length > 0 ? [...fromProblemIds] : undefined,
  };
}

/** The mutation input of an update. */
export function updateIncidentInput({
  id,
  draft,
}: {
  id: string;
  draft: IncidentDraft;
}) {
  return {
    id,
    title: draft.title.trim(),
    // `null` clears it; leaving it out would keep the stored text.
    description: draft.description.trim() || null,
    severity: draft.severity,
    healthOverride: draft.healthOverride === "none" ? null : draft.healthOverride,
    suppressNotifications: draft.suppressNotifications,
    systemIds: [...draft.systemIds],
  };
}

// --- Create link and its prefill ------------------------------------------------

/** Search params of the create page that carry its preset. */
const PRESET_PARAMS = {
  system: "system",
  /** Legacy name of `system` (the old `?action=create&systemId=` links). */
  legacySystem: "systemId",
  title: "title",
  severity: "severity",
  problem: "problem",
} as const;

/**
 * Href of the create editor, optionally pre-filled. Every "Report incident" /
 * "Report incident" / "Open incident" entry point links here.
 */
export function incidentCreateHref(preset: IncidentCreatePreset = {}): string {
  const params = new URLSearchParams();
  for (const id of preset.systemIds ?? []) params.append(PRESET_PARAMS.system, id);
  if (preset.title) params.set(PRESET_PARAMS.title, preset.title);
  if (preset.severity) params.set(PRESET_PARAMS.severity, preset.severity);
  for (const id of preset.fromProblemIds ?? []) params.append(PRESET_PARAMS.problem, id);
  const path = resolveRoute(incidentRoutes.routes.create);
  const query = params.toString();
  return query === "" ? path : `${path}?${query}`;
}

/** Non-blank, trimmed, de-duplicated ids. */
function idList(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter((value) => value !== ""))];
}

/** The create preset carried by the page's search params (unknown values dropped). */
export function readIncidentCreatePreset({
  searchParams,
}: {
  searchParams: URLSearchParams;
}): IncidentCreatePreset {
  const systems = idList([
    ...searchParams.getAll(PRESET_PARAMS.system),
    ...searchParams.getAll(PRESET_PARAMS.legacySystem),
  ]);
  const problems = idList(searchParams.getAll(PRESET_PARAMS.problem));
  const severity = IncidentSeverityEnum.safeParse(searchParams.get(PRESET_PARAMS.severity));
  const title = searchParams.get(PRESET_PARAMS.title)?.trim();
  const preset: IncidentCreatePreset = {};
  if (systems.length > 0) preset.systemIds = systems;
  if (problems.length > 0) preset.fromProblemIds = problems;
  if (severity.success) preset.severity = severity.data;
  if (title) preset.title = title;
  return preset;
}

/** Parse a health choice from the segmented control (unknown = "none"). */
export function parseHealthChoice(value: string): IncidentHealthChoice {
  const parsed = IncidentHealthOverrideEnum.safeParse(value);
  return parsed.success ? parsed.data : "none";
}

/**
 * Which systems the picker offers. The GLOBAL incident rule covers every
 * system the caller can see; otherwise exactly what the backend accepts on a
 * referenced system: Respond to report an incident, Manage to edit one.
 */
export function systemPickAction({
  mode,
  allowGlobal,
}: {
  mode: "create" | "edit";
  allowGlobal: boolean;
}): "read" | "operate" | "manage" {
  if (allowGlobal) return "read";
  return mode === "edit" ? "manage" : "operate";
}
