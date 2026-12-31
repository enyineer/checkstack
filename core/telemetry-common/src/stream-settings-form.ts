import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { defineFieldKind, field, type FormSection } from "@checkstack/common";

/**
 * Shared building blocks of the log, metric and trace stream settings forms.
 * Each stream kind declares its own form in its `*-common` (its config schema
 * carries the field hints, so the form, the AI tools and the API docs read
 * the same definition); the parts every kind has (name, description,
 * environment, the mapping between a stored stream and the flat form value)
 * live here once.
 */

/** The section holding a stream's name, description and environment. */
export const STREAM_DETAILS_SECTION: FormSection = { id: "details", title: "Details" };

/**
 * A sample rate stored as a fraction from 0 to 1 and edited as a percentage.
 * Telemetry frontend contributes its renderer; agents see a number from 0 to 1.
 */
export const telemetrySampleRateKind = defineFieldKind({
  plugin: pluginMetadata,
  id: "sample-rate",
  valueSchema: z.number().min(0).max(1),
  fallback: "json",
});

/** The UI hints of a stream's environment field (the type comes from the catalog). */
export const STREAM_ENVIRONMENT_FIELD_UI = {
  label: "Environment",
  description:
    "The stream shows up when this environment is chosen. Leave empty to show it in every environment.",
  section: STREAM_DETAILS_SECTION.id,
} as const;

/**
 * Name and description of a stream. Spread into a stream kind's settings
 * schema next to its environment field and config fields.
 */
export function streamDetailsShape() {
  return {
    name: field.text({
      label: "Name",
      placeholder: "checkout-service",
      minLength: 1,
      maxLength: 255,
      section: STREAM_DETAILS_SECTION.id,
    }),
    description: field
      .textarea({
        label: "Description",
        placeholder: "What this stream receives and from where",
        maxLength: 2000,
        section: STREAM_DETAILS_SECTION.id,
      })
      .optional(),
  };
}

/** The stored parts of a stream the settings form edits. */
export interface StreamSettingsSource<C extends object> {
  name: string;
  description: string | null;
  environmentId: string | null;
  config: C;
}

/** The update body the settings form sends. */
export interface StreamSettingsUpdate {
  name: string;
  description: string | null;
  environmentId: string | null;
  config: Record<string, unknown>;
}

/**
 * The flat form value of a stream: name, description, environment and the
 * config fields the form edits, side by side. An unset environment or
 * description is left out, so the picker and the text area show empty.
 */
export function streamToSettingsValue<C extends object>({
  stream,
  configKeys,
}: {
  stream: StreamSettingsSource<C>;
  configKeys: readonly (keyof C & string)[];
}): Record<string, unknown> {
  const value: Record<string, unknown> = { name: stream.name };
  if (stream.description) value.description = stream.description;
  if (stream.environmentId) value.environmentId = stream.environmentId;
  for (const key of configKeys) value[key] = stream.config[key];
  return value;
}

/**
 * The update body of a saved form value: trimmed name, a blank description
 * and an empty environment become `null` (clear), and only the config fields
 * the form edits are sent (the server merges them over the stored config, so
 * fields edited elsewhere, such as severity rules, are kept).
 */
export function settingsValueToStreamUpdate({
  value,
  configKeys,
}: {
  value: Record<string, unknown>;
  configKeys: readonly string[];
}): StreamSettingsUpdate {
  const config: Record<string, unknown> = {};
  for (const key of configKeys) {
    if (value[key] !== undefined) config[key] = value[key];
  }
  const description = typeof value.description === "string" ? value.description.trim() : "";
  const environmentId =
    typeof value.environmentId === "string" && value.environmentId.length > 0
      ? value.environmentId
      : null;
  return {
    name: typeof value.name === "string" ? value.name.trim() : "",
    description: description.length > 0 ? description : null,
    environmentId,
    config,
  };
}
