import { requiredMessage } from "@checkstack/common";
import {
  prepareConfigSubmit,
  type EditorIssue,
  type JsonSchema,
} from "@checkstack/ui";

/**
 * Pure rules of the connection editor page (`ConnectionEditorPage`). See
 * `connectionEditor.logic.test.ts`.
 */

/** The editor's sections, in page order. */
export type ConnectionSectionId = "connection" | "settings" | "test";

/** Anchor prefix of the connection editor's sections. */
export const CONNECTION_EDITOR_PREFIX = "ic";
/** DOM id of the name input. */
export const CONNECTION_NAME_ANCHOR = "ic-name";
/** Prefix of the provider config fields' DOM ids (`ic-field-<key>`). */
export const CONNECTION_FIELD_PREFIX = "ic-field";

/**
 * What blocks the save, each anchored on its field: a missing name, then
 * every invalid provider setting (the same check the server runs).
 */
export function connectionEditorIssues({
  name,
  schema,
  value,
  stored,
  keepExistingSecretFields,
}: {
  name: string;
  schema: JsonSchema | undefined;
  value: Record<string, unknown>;
  /** The saved config of an edited connection (see `prepareConfigSubmit`). */
  stored?: Record<string, unknown>;
  keepExistingSecretFields: string[];
}): EditorIssue<ConnectionSectionId>[] {
  const issues: EditorIssue<ConnectionSectionId>[] = [];
  if (name.trim() === "") {
    issues.push({ section: "connection", anchor: CONNECTION_NAME_ANCHOR, message: requiredMessage({ field: "connection name" }) });
  }
  if (!schema) return issues;
  const prepared = prepareConfigSubmit({ schema, value, stored, keepExistingSecretFields });
  if (prepared.ok) return issues;
  for (const [path, message] of Object.entries(prepared.errors)) {
    const key = path.split(".")[0] ?? path;
    const label = schema.properties?.[key]?.title ?? key;
    const text = message.replace(/\.$/, "");
    issues.push({
      section: "settings",
      anchor: `${CONNECTION_FIELD_PREFIX}-${key}`,
      message: text.includes(label) ? text : `${label}: ${text}`,
    });
  }
  return issues;
}

/**
 * The one line the collapsed settings section shows: the set values in field
 * order. A secret never shows its value, only whether it is set or stored.
 */
export function connectionSettingsSummary({
  schema,
  value,
  keepExistingSecretFields,
}: {
  schema: JsonSchema | undefined;
  value: Record<string, unknown>;
  keepExistingSecretFields: readonly string[];
}): string {
  const parts: string[] = [];
  for (const [key, property] of Object.entries(schema?.properties ?? {})) {
    if (property["x-hidden"]) continue;
    const label = property.title ?? key;
    const current = value[key];
    const filled = typeof current === "string" ? current.trim() !== "" : current !== undefined && current !== null;
    if (property["x-secret"]) {
      if (filled) parts.push(`${label} set`);
      else if (keepExistingSecretFields.includes(key)) parts.push(`${label} stored`);
      continue;
    }
    if (!filled) continue;
    if (typeof current === "boolean") {
      if (current) parts.push(label);
      continue;
    }
    if (typeof current === "string" || typeof current === "number") parts.push(String(current));
  }
  return parts.length === 0 ? "Nothing set yet" : parts.join(", ");
}

/** The save bar's line: what saving does. */
export function connectionSaveSummary({
  mode,
  providerName,
  usedBy,
  name,
}: {
  mode: "create" | "edit";
  providerName: string;
  /** What uses connections of this provider: "Automations", "On-call schedules". */
  usedBy: string;
  name: string;
}): string {
  const named = name.trim() === "" ? "" : ` "${name.trim()}"`;
  return mode === "create"
    ? `Adds the ${providerName} connection${named}. ${usedBy} can use it right away.`
    : `Saves the ${providerName} connection${named}. Whatever uses it picks up the change.`;
}

/** A blank input and a missing key mean the same. */
const isBlank = (entry: unknown): boolean => entry === undefined || entry === "";

/** Whether the draft differs from what the editor opened with (blank equals missing). */
export function connectionEditorDirty({
  initial,
  value,
}: {
  initial: { name: string; config: Record<string, unknown> };
  value: { name: string; config: Record<string, unknown> };
}): boolean {
  if (initial.name.trim() !== value.name.trim()) return true;
  const keys = new Set([...Object.keys(initial.config), ...Object.keys(value.config)]);
  for (const key of keys) {
    const before = initial.config[key];
    const after = value.config[key];
    if (isBlank(before) && isBlank(after)) continue;
    if (JSON.stringify(before) !== JSON.stringify(after)) return true;
  }
  return false;
}

/**
 * What "Test connection" tries. A new connection, or an edit whose draft
 * carries every secret, is tested as drafted (nothing is saved). An edit that
 * keeps a stored secret can only be tested as SAVED: the stored secret never
 * reaches the browser. `stale` then says the draft has unsaved changes the
 * test does not cover.
 */
export type ConnectionTestPlan =
  | { kind: "draft" }
  | { kind: "saved"; stale: boolean };

export function connectionTestPlan({
  mode,
  value,
  keepExistingSecretFields,
  configDirty,
}: {
  mode: "create" | "edit";
  value: Record<string, unknown>;
  keepExistingSecretFields: readonly string[];
  configDirty: boolean;
}): ConnectionTestPlan {
  if (mode === "create") return { kind: "draft" };
  const keepsStoredSecret = keepExistingSecretFields.some((key) => {
    const current = value[key];
    return typeof current !== "string" || current.trim() === "";
  });
  if (!keepsStoredSecret && configDirty) return { kind: "draft" };
  return { kind: "saved", stale: configDirty };
}

/**
 * The secrets a blank input keeps on an edit: only those the connection lists
 * as stored. An optional secret never saved stays empty (not "stored"); a new
 * connection keeps nothing.
 */
export function connectionKeptSecrets({
  mode,
  connection,
}: {
  mode: "create" | "edit";
  connection: { storedSecretFields: readonly string[] } | undefined;
}): string[] {
  return mode === "edit" ? [...(connection?.storedSecretFields ?? [])] : [];
}
