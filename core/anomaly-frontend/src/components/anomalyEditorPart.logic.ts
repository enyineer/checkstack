import type { AnomalySettings, PartialAnomalySettings } from "@checkstack/anomaly-common";
import type { ReadState } from "@checkstack/frontend-api";
import type { SettingsCheck } from "./settingsValidation.logic";

/** Form values of one system's "Anomaly exceptions" sheet section. */
export interface AnomalyExceptionsFormValues {
  enabled: boolean;
  baselineWindow: string;
  notify: boolean;
  fieldOverrides: NonNullable<PartialAnomalySettings["fieldOverrides"]>;
}

/** A read of a stored versioned record (`null` when nothing is stored). */
type StoredSettingsQuery<T> = ReadState<{ data: T } | null>;

/**
 * The exceptions section's loaded state: defined once BOTH queries succeeded,
 * also when either answered `null` (nothing stored), which is a loaded state.
 * Gating on truthy `data` instead left a system without exceptions unseeded
 * forever, showing the platform defaults rather than the check's.
 */
export function loadedExceptionSettings({
  assignment,
  template,
}: {
  assignment: StoredSettingsQuery<PartialAnomalySettings>;
  template: StoredSettingsQuery<AnomalySettings>;
}):
  | { assignment: PartialAnomalySettings | null; template: AnomalySettings | null }
  | undefined {
  if (assignment.state !== "ready" || template.state !== "ready") return undefined;
  return {
    assignment: assignment.data?.data ?? null,
    template: template.data?.data ?? null,
  };
}

/**
 * Seed the exceptions form: a value the system overrides wins, otherwise the
 * CHECK's anomaly default shows (not the platform default), so an untouched
 * sheet reads what this system actually inherits and saving an unrelated edit
 * never pins a stale platform value.
 */
export function exceptionsFormValues({
  assignment,
  template,
}: {
  assignment: PartialAnomalySettings | null | undefined;
  template: AnomalySettings | null | undefined;
}): AnomalyExceptionsFormValues {
  return {
    enabled: assignment?.enabled ?? template?.enabled ?? true,
    baselineWindow: assignment?.baselineWindow ?? template?.baselineWindow ?? "7d",
    notify: assignment?.notify ?? template?.notify ?? true,
    fieldOverrides: assignment?.fieldOverrides ?? {},
  };
}

/**
 * What a save stores for the system: only the values that differ from what the
 * check gives it. Everything else stays unset and keeps following the check, so
 * changing one exception never pins the others.
 */
export function exceptionsToStore({
  values,
  template,
}: {
  values: PartialAnomalySettings;
  template: AnomalySettings | null | undefined;
}): PartialAnomalySettings {
  const inherited = exceptionsFormValues({ assignment: undefined, template });
  const { enabled, baselineWindow, notify, fieldOverrides } = values;
  return {
    ...(enabled === inherited.enabled ? {} : { enabled }),
    ...(baselineWindow === inherited.baselineWindow ? {} : { baselineWindow }),
    ...(notify === inherited.notify ? {} : { notify }),
    ...(Object.keys(fieldOverrides ?? {}).length > 0 ? { fieldOverrides } : {}),
  };
}

/** Editor part id of the check-level "Anomaly defaults" section. */
export const ANOMALY_DEFAULTS_PART_ID = "anomaly.defaults";

/** Editor part id of one system's "Anomaly exceptions" section. */
export function anomalyExceptionsPartId({ systemId }: { systemId: string }): string {
  return `anomaly.exceptions:${systemId}`;
}

/**
 * Save an anomaly settings section as part of the editor page's one Save.
 * Invalid values show their problems in the section (`onInvalid`) and fail the
 * part with the section's error line, so the page keeps it staged and lists
 * it; valid values are persisted with `persist`.
 */
export async function saveAnomalySettingsPart<T>({
  check,
  onInvalid,
  persist,
}: {
  check: SettingsCheck<T>;
  onInvalid: () => void;
  persist: (value: T) => Promise<unknown>;
}): Promise<void> {
  if (!check.ok) {
    onInvalid();
    throw new Error(check.formError || "Fix the highlighted anomaly settings.");
  }
  await persist(check.value);
}
