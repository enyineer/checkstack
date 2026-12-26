import { formatDuration, requiredMessage } from "@checkstack/common";
import { providerDisplayName } from "@checkstack/gitops-common";
import {
  configSaveErrors,
  schemaSectionIssues,
  type EditorIssue,
  type FieldErrorMap,
  type FieldProblem,
  type JsonSchema,
  type SchemaFormSection,
} from "@checkstack/ui";

/** A provider as `listProviders` returns it (the fields the editor reads). */
export interface EditableProvider {
  id: string;
  type: string;
  target: string;
  pathPattern: string;
  baseUrl: string | null;
  hasAuthToken: boolean;
  syncInterval: number;
  deletionPolicy: string;
  /** The provider's type-specific config (allow-list, team defaults). */
  config?: Record<string, unknown>;
}

/**
 * The config form value an opening editor starts from (a new provider starts
 * empty; the form fills in its schema defaults). The type-specific config
 * (for example a Backstage allow-list) is merged in, so editing a provider
 * shows every field its type declares.
 */
export function providerInitialConfig({
  provider,
}: {
  provider?: EditableProvider;
}): Record<string, unknown> {
  if (!provider) return {};
  return {
    ...provider.config,
    target: provider.target,
    pathPattern: provider.pathPattern,
    syncInterval: provider.syncInterval,
    deletionPolicy: provider.deletionPolicy,
    ...(provider.baseUrl ? { baseUrl: provider.baseUrl } : {}),
  };
}

/** Secret fields whose stored value a blank input keeps (edit mode only). */
export function providerKeptSecrets({ provider }: { provider?: EditableProvider }): string[] {
  return provider?.hasAuthToken ? ["authToken"] : [];
}

/** Check the form before it is sent (see `prepareConfigSubmit`). */
export { prepareConfigSubmit as prepareProviderConfig } from "@checkstack/ui";

/**
 * Map a rejected save onto the form: field issues inline, anything else (an
 * unknown type, a network error) as the form-level message.
 */
export function providerSaveErrors({
  schema,
  error,
}: {
  schema: JsonSchema;
  error: unknown;
}): { fieldErrors: FieldErrorMap; message: string | undefined } {
  return configSaveErrors({ schema, error, fallback: "Saving the provider failed." });
}

// ─── Full-page editor ───────────────────────────────────────────────────────

/** Anchor prefix of the provider editor's sections. */
export const PROVIDER_EDITOR_PREFIX = "gp";
/** Prefix of the config fields' DOM ids (`gp-field-<key>`). */
export const PROVIDER_FIELD_PREFIX = "gp-field";
/** DOM id of the provider type picker. */
export const PROVIDER_TYPE_ANCHOR = "gp-type";
/** The editor's first section: which host the provider reads from. */
export const PROVIDER_SOURCE_SECTION = "source";

/**
 * What blocks the save, each anchored on its field: no type picked, then
 * every invalid config field in section order. Messages name the field. A
 * nested error is anchored on its own (deepest) field id; the editor finds the
 * nearest input around it when jumping.
 */
export function providerEditorIssues({
  typeId,
  sections,
  value,
  keepExistingSecretFields,
}: {
  typeId: string | undefined;
  sections: readonly SchemaFormSection[];
  value: Record<string, unknown>;
  keepExistingSecretFields: string[];
}): EditorIssue[] {
  if (!typeId) {
    return [
      { section: PROVIDER_SOURCE_SECTION, anchor: PROVIDER_TYPE_ANCHOR, message: requiredMessage({ field: "provider type", verb: "choose" }) },
    ];
  }
  return schemaSectionIssues({
    sections,
    value,
    keptSecrets: keepExistingSecretFields,
    idPrefix: PROVIDER_FIELD_PREFIX,
  });
}

/**
 * The issues of the schema plus what a field's own editor reports (an
 * unfinished line of the team list), which no schema can see.
 */
export function withReportedProblems({
  issues,
  sections,
  reported,
}: {
  issues: readonly EditorIssue[];
  sections: readonly SchemaFormSection[];
  /** Per section id, what its form reported last. */
  reported: Readonly<Record<string, readonly FieldProblem[]>>;
}): EditorIssue[] {
  const known = new Set(issues.map(({ anchor }) => anchor));
  const extra = sections.flatMap((section) =>
    (reported[section.id] ?? []).flatMap(({ fieldId, message }) =>
      fieldId === undefined || known.has(fieldId)
        ? []
        : [{ section: section.id, anchor: fieldId, message }],
    ),
  );
  return [...issues, ...extra];
}

/** The save bar's line: what saving does. */
export function providerSaveSummary({
  mode,
  typeLabel,
  value,
}: {
  mode: "create" | "edit";
  typeLabel: string | undefined;
  value: Record<string, unknown>;
}): string {
  const target =
    typeof value.target === "string" && value.target.trim() !== ""
      ? providerDisplayName({ config: value, target: value.target.trim() }).name
      : undefined;
  const interval = typeof value.syncInterval === "number" ? ` every ${formatDuration({ ms: value.syncInterval * 1000 })}` : "";
  const what = typeLabel ? `${typeLabel} provider` : "provider";
  if (mode === "edit") return `Saves the ${what}${target ? ` for ${target}` : ""}. The next sync uses the new settings.`;
  return `Adds a ${what}${target ? ` that syncs ${target}${interval}` : ""}.`;
}

/** A blank input and a missing key mean the same. */
const isBlank = (entry: unknown): boolean => entry === undefined || entry === "";

/** Whether the draft differs from what the editor opened with. */
export function providerEditorDirty({
  initial,
  value,
}: {
  initial: Record<string, unknown>;
  value: Record<string, unknown>;
}): boolean {
  const keys = new Set([...Object.keys(initial), ...Object.keys(value)]);
  for (const key of keys) {
    const before = initial[key];
    const after = value[key];
    if (isBlank(before) && isBlank(after)) continue;
    if (JSON.stringify(before) !== JSON.stringify(after)) return true;
  }
  return false;
}
