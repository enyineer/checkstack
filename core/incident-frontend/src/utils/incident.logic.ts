import type {
  IncidentHealthOverride,
  IncidentSeverity,
  IncidentStatus,
} from "@checkstack/incident-common";

/**
 * Pure, DOM-free helpers for the incident plugin: list ordering and the two
 * form validators. Kept out of the page/dialog components so the comparator's
 * tie-breaking and the validation ordering are testable in isolation.
 */

/** The minimal incident shape the history list sorts on. */
export interface SortableIncident {
  status: IncidentStatus;
  createdAt: Date | string;
}

/**
 * Sort incidents for the system history list: active (non-resolved) incidents
 * first, then by creation date descending (newest first). Pure and stable with
 * respect to the comparator; does not mutate the input (use with `toSorted`).
 */
export function compareIncidentHistory(
  a: SortableIncident,
  b: SortableIncident,
): number {
  const aActive = a.status === "resolved" ? 1 : 0;
  const bActive = b.status === "resolved" ? 1 : 0;
  if (aActive !== bActive) return aActive - bActive;
  return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
}

/**
 * Sort a copy of the incidents by {@link compareIncidentHistory}. Returns a new
 * array; the input is left untouched.
 */
export function sortIncidentHistory<T extends SortableIncident>(
  incidents: T[],
): T[] {
  return incidents.toSorted(compareIncidentHistory);
}

/** Result of validating an incident-related form. */
export type IncidentFormValidation =
  | { ok: true }
  | { ok: false; error: string };

/**
 * Validate the incident editor: a non-blank (trimmed) title and at least one
 * affected system, checked in that order (title first).
 */
export function validateIncidentForm({
  title,
  selectedSystemCount,
}: {
  title: string;
  selectedSystemCount: number;
}): IncidentFormValidation {
  if (!title.trim()) {
    return { ok: false, error: "Title is required" };
  }
  if (selectedSystemCount === 0) {
    return { ok: false, error: "At least one system must be selected" };
  }
  return { ok: true };
}

/** The fields of the incident editor that carry inline validation. */
export type IncidentFieldKey = "title" | "systems";

/**
 * Per-field error map for the incident editor. Mirrors the DynamicForm
 * approach: a single map is the source of truth for both the inline messages
 * rendered under each field and submit-validity (valid iff the map is empty).
 * Keys are omitted when the field is valid so callers can check
 * `Object.keys(errors).length === 0`.
 */
export function deriveIncidentFieldErrors({
  title,
  selectedSystemCount,
}: {
  title: string;
  selectedSystemCount: number;
}): Partial<Record<IncidentFieldKey, string>> {
  const errors: Partial<Record<IncidentFieldKey, string>> = {};
  if (!title.trim()) {
    errors.title = "Title is required";
  }
  if (selectedSystemCount === 0) {
    errors.systems = "At least one system must be selected";
  }
  return errors;
}

/**
 * Validate an incident status-update message: a non-blank (trimmed) message is
 * required.
 */
export function validateIncidentUpdate({
  message,
}: {
  message: string;
}): IncidentFormValidation {
  if (!message.trim()) {
    return { ok: false, error: "Update message is required" };
  }
  return { ok: true };
}

/**
 * Whether the CREATE editor holds anything the user would lose on close. The
 * baseline is the preset the editor opened with (a system's "Declare
 * incident", a problem's "Open incident"), not an empty form: otherwise a
 * pre-filled dialog counts as dirty the moment it opens and closing it nags.
 */
export function isCreateDraftDirty({
  preset,
  draft,
}: {
  preset: { title?: string; severity?: IncidentSeverity; systemIds?: string[] } | undefined;
  draft: {
    title: string;
    description: string;
    severity: IncidentSeverity;
    healthOverride: IncidentHealthOverride | "none";
    suppressNotifications: boolean;
    systemIds: string[];
    ownerTeamId: string | null;
  };
}): boolean {
  const initial = [...(preset?.systemIds ?? [])].toSorted();
  const current = draft.systemIds.toSorted();
  const systemsChanged =
    initial.length !== current.length || initial.some((id, i) => id !== current[i]);
  return (
    draft.title.trim() !== (preset?.title ?? "") ||
    draft.description.trim() !== "" ||
    draft.severity !== (preset?.severity ?? "major") ||
    draft.healthOverride !== "none" ||
    draft.suppressNotifications ||
    systemsChanged ||
    draft.ownerTeamId !== null
  );
}
