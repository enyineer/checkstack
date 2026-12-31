import { isTimeZone } from "./time-zones";
import { sharedState } from "./shared-state";
import { declaredId, type DeclaringPlugin } from "./qualified-id";
import { pluginError } from "./plugin-errors";
import { rangeMessage } from "./glossary";
import { z } from "zod";

import type { ResourceType } from "./access-utils";
import {
  DurationObjectSchema,
  DURATION_UNIT_LABELS,
  DURATION_UNIT_MS,
  formatDuration,
  requireDurationLiteral,
  type DurationLiteral,
  type DurationObject,
  type DurationStorageUnit,
} from "./duration";
import { toJsonSchema } from "./schema-utils";
import { isMessageRef, resolveText, type Text } from "./text";
import { MAX_RESOURCE_ID_CHARS } from "./ids";
import type { EditorType } from "./types";
import {
  configRegistry,
  getConfigMeta,
  secret,
  type ConfigMeta,
  type FieldEnumLabel,
  type FormSection,
  type RegistryConfigHint,
} from "./zod-config";

// ============================================================================
// THE SHARED FIELD SYSTEM
//
// One zod schema per configurable shape, in the owning `*-common` package,
// with typed UI hints. The UI (`SchemaForm` / `DynamicForm`), AI agents (the
// served JSON Schema and the generated dry run) and GitOps all read the same
// definition. Every hint is PLAIN DATA stored in `configRegistry` under an
// `x-*` key and copied onto the JSON Schema by `toJsonSchema`, so a schema
// renders the same way on every page and an agent sees what a person sees.
// ============================================================================

/** Rich help behind the "i" button next to a field's label (`x-help`). */
export interface FieldHelp {
  summary: Text;
  details?: Text;
  example?: Text;
  docsPath?: string;
}

/**
 * UI hints every field kind accepts.
 *
 * - `label`, `description`, `placeholder` and `help` are {@link Text}: a plain
 *   English string or a `defineMessages` ref. The served JSON Schema always
 *   carries the resolved (English) string; when a ref was given its key is
 *   recorded in the `x-messages` hint so a translation provider can translate
 *   later without a definition change.
 * - `label` is sentence case; without it the form humanizes the key.
 * - `description` is the short helper line under the label (and the field's
 *   JSON Schema `description`, which agents read).
 * - `example` is shown as an example to people and served to agents as the
 *   JSON Schema `examples` entry.
 * - `section` names a section declared with {@link defineForm}; `advanced`
 *   puts the field under that section's "More options".
 */
export interface FieldUi {
  label?: Text;
  description?: Text;
  help?: FieldHelp;
  placeholder?: Text;
  example?: unknown;
  section?: string;
  advanced?: boolean;
  order?: number;
  hiddenWhen?: Record<string, string[]>;
  width?: "sm" | "md" | "full";
}

function resolveHelp(help: FieldHelp): NonNullable<ConfigMeta["x-help"]> {
  return {
    summary: resolveText(help.summary),
    ...(help.details === undefined ? {} : { details: resolveText(help.details) }),
    ...(help.example === undefined ? {} : { example: resolveText(help.example) }),
    ...(help.docsPath === undefined ? {} : { docsPath: help.docsPath }),
  };
}

/**
 * The `x-messages` hint of a field: the keys of every {@link Text} that was a
 * message ref (plain strings carry no key). Empty when none was.
 */
function messageKeys(ui: FieldUi | undefined): Pick<ConfigMeta, "x-messages"> {
  const keys: NonNullable<ConfigMeta["x-messages"]> = {};
  const note = ({
    slot,
    text,
  }: {
    slot: keyof NonNullable<ConfigMeta["x-messages"]>;
    text: Text | undefined;
  }) => {
    if (text !== undefined && isMessageRef(text)) keys[slot] = text.key;
  };
  note({ slot: "title", text: ui?.label });
  note({ slot: "description", text: ui?.description });
  note({ slot: "placeholder", text: ui?.placeholder });
  note({ slot: "help", text: ui?.help?.summary });
  return Object.keys(keys).length > 0 ? { "x-messages": keys } : {};
}

/** Apply the standard hints to a schema and register its `x-*` hints. */
function withUi<T extends z.ZodTypeAny>({
  schema,
  ui,
  hints = {},
}: {
  schema: T;
  ui: FieldUi | undefined;
  hints?: ConfigMeta;
}): T {
  // Clone-producing calls (`describe`, `meta`) drop the config registry entry,
  // so read the existing hints (e.g. `secret()`'s) before cloning.
  const existing = getConfigMeta(schema);
  let out: z.ZodTypeAny = schema;
  if (ui?.description !== undefined) out = out.describe(resolveText(ui.description));
  const standard: Record<string, unknown> = {};
  if (ui?.label !== undefined) standard.title = resolveText(ui.label);
  if (ui?.example !== undefined) standard.examples = [ui.example];
  if (Object.keys(standard).length > 0) out = out.meta(standard);
  const meta: ConfigMeta = {
    ...existing,
    ...hints,
    ...(ui?.help === undefined ? {} : { "x-help": resolveHelp(ui.help) }),
    ...(ui?.placeholder === undefined
      ? {}
      : { "x-placeholder": resolveText(ui.placeholder) }),
    ...messageKeys(ui),
    ...(ui?.section === undefined ? {} : { "x-section": ui.section }),
    ...(ui?.advanced ? { "x-advanced": true } : {}),
    ...(ui?.order === undefined ? {} : { "x-order": ui.order }),
    ...(ui?.hiddenWhen === undefined ? {} : { "x-hidden-when": ui.hiddenWhen }),
    ...(ui?.width === undefined ? {} : { "x-width": ui.width }),
  };
  if (Object.keys(meta).length > 0) configRegistry.add(out, meta);
  return out as T;
}

// ----------------------------------------------------------------------------
// Branded references: field kinds, options resolvers, config registries
// ----------------------------------------------------------------------------

declare const fieldKindBrand: unique symbol;
declare const optionsResolverBrand: unique symbol;
declare const configRegistryBrand: unique symbol;

/**
 * A field kind a plugin defines when the built-in kinds cannot express a
 * field (a scope tree, a links list, ...). Its `valueSchema` is the ONE
 * definition of the value: the backend and AI validate with it, and the
 * contributed renderer (`FieldRendererSlot`) is typed from it. Without a
 * loaded renderer the form falls back to the kind's `fallback` input with a
 * notice.
 */
export interface FieldKind<T = unknown> {
  readonly id: string & { readonly [fieldKindBrand]: true };
  readonly valueSchema: z.ZodType<T>;
  readonly fallback: "text" | "json";
  /** Phantom carrier of the value type. */
  readonly _value?: T;
}

/** The value type a field kind edits. */
export type FieldKindValue<K> = K extends FieldKind<infer T> ? T : never;

const definedFieldKinds = sharedState({
  key: "common.fieldKinds",
  create: () => new Map<string, FieldKind>(),
});

/** The parts of a definition two copies of one package must agree on. */
function fieldKindShape(kind: Pick<FieldKind, "valueSchema" | "fallback">): string {
  return JSON.stringify({
    fallback: kind.fallback,
    value: z.toJSONSchema(kind.valueSchema, {
      unrepresentable: "any",
      io: "input",
    }),
  });
}

function registerFieldKind<T>(kind: {
  id: string;
  valueSchema: z.ZodType<T>;
  fallback: "text" | "json";
}): FieldKind<T> {
  const existing = definedFieldKinds.get(kind.id);
  if (existing) {
    // The same definition evaluated again (a hot reload, a plugin bundling the
    // owner's `*-common`) is fine; a different one under a taken id is not.
    if (
      existing.valueSchema !== (kind.valueSchema as z.ZodType) &&
      fieldKindShape(existing) !== fieldKindShape(kind as FieldKind)
    ) {
      throw pluginError({
        code: "CSP305",
        message:
          `defineFieldKind: the id "${kind.id}" is already defined with another value schema or fallback. ` +
          `Ids are shared by every plugin: use your own "<pluginId>.<name>", or import the existing kind.`,
      });
    }
    return existing as FieldKind<T>;
  }
  const defined = kind as FieldKind<T>;
  definedFieldKinds.set(kind.id, defined as FieldKind);
  return defined;
}

/**
 * Define a field kind in the owning plugin's `*-common` package. Ids are
 * `<pluginId>.<name>` and unique across the platform.
 *
 * @example
 * ```ts
 * export const scopeTreeKind = defineFieldKind({
 *   plugin: pluginMetadata,
 *   id: "scope-tree", // -> "statuspage.scope-tree"
 *   valueSchema: z.array(z.string()),
 *   fallback: "json",
 * });
 * const schema = z.object({ scope: field.custom(scopeTreeKind, { label: "Scope" }) });
 * ```
 */
export function defineFieldKind<T>({
  plugin,
  id,
  valueSchema,
  fallback = "json",
}: {
  plugin: DeclaringPlugin;
  id: string;
  valueSchema: z.ZodType<T>;
  fallback?: "text" | "json";
}): FieldKind<T> {
  return registerFieldKind({
    id: declaredId({ plugin, id, what: "defineFieldKind" }),
    valueSchema,
    fallback,
  });
}

/**
 * A named list of options that is NOT a team-scopable resource (span names of
 * a stream, label keys, a provider's projects). Defined once in the owning
 * `*-common`; the owning frontend contributes the resolver through
 * `OptionsResolverSlot`. A typo is a compile error instead of a run-time
 * "resolver not found". For entity ids use {@link field.resource}.
 */
export interface OptionsResolverRef {
  readonly id: string & { readonly [optionsResolverBrand]: true };
}

const definedOptionsResolvers = sharedState({
  key: "common.optionsResolvers",
  create: () => new Map<string, OptionsResolverRef>(),
});

/** Define an options resolver reference. Ids are `<pluginId>.<name>`. */
export function defineOptionsResolver({
  plugin,
  id: localId,
}: {
  plugin: DeclaringPlugin;
  id: string;
}): OptionsResolverRef {
  const id = declaredId({ plugin, id: localId, what: "defineOptionsResolver" });
  const existing = definedOptionsResolvers.get(id);
  if (existing) return existing;
  const ref = { id } as OptionsResolverRef;
  definedOptionsResolvers.set(id, ref);
  return ref;
}

/** Every options resolver defined in this process (guards and boot checks). */
export function listDefinedOptionsResolvers(): readonly OptionsResolverRef[] {
  return [...definedOptionsResolvers.values()];
}

/**
 * A registry of plugin parts whose config is stored opaquely by a platform
 * contract (integration providers, notification strategies, auth strategies,
 * telemetry source types). The owning backend registers a validator for it
 * with the AI backend, so the generated dry run of every procedure carrying a
 * {@link registryConfig} validates the inner config against the real part
 * schema and reports every issue with its path and a fix.
 */
export interface ConfigRegistryRef {
  readonly id: string & { readonly [configRegistryBrand]: true };
  /** Sentence-case noun of one part, e.g. "Integration provider". */
  readonly label: string;
}

/** Define a config registry reference in the owning platform `*-common`. */
export function defineConfigRegistry({
  plugin,
  id,
  label,
}: {
  plugin: DeclaringPlugin;
  id: string;
  label: string;
}): ConfigRegistryRef {
  return {
    id: declaredId({ plugin, id, what: "defineConfigRegistry" }),
    label,
  } as ConfigRegistryRef;
}

/**
 * The opaque config field of a contract input, declared as belonging to a
 * registered part: `{ providerId, config: registryConfig({ registry, typeField:
 * "providerId" }) }`. The value stays `Record<string, unknown>` on the wire;
 * the marker tells the AI dry run to validate it against the part's schema.
 *
 * - `typeField`: dotted path from the procedure input root to the part id.
 * - `objectIdField`: for an update that does not repeat the type, the dotted
 *   path to the id of the existing object; the validator looks its type up.
 * - `typeKey`: the key of a sibling field naming the part, for a config inside
 *   an array item (`{ type, config }` blocks of a layout).
 * - `mode`: `replace` (default) or `patch` (only the sent fields change).
 * - `secretsKept`: an update that keeps the stored value of an omitted secret.
 * - `validatedByOwner`: the owner checks the config itself; the marker only
 *   says whose schema (and so which secret fields) applies.
 *
 * `typeKey` and `objectIdField` can be combined: the sibling wins, and the
 * object's type applies when an update leaves the sibling out.
 */
export function registryConfig({
  registry,
  typeField,
  objectIdField,
  typeKey,
  mode = "replace",
  secretsKept = false,
  validatedByOwner = false,
}: {
  registry: ConfigRegistryRef;
  typeField?: string;
  objectIdField?: string;
  typeKey?: string;
  mode?: "replace" | "patch";
  secretsKept?: boolean;
  validatedByOwner?: boolean;
}): z.ZodRecord<z.ZodString, z.ZodUnknown> {
  if (typeField === undefined && objectIdField === undefined && typeKey === undefined) {
    throw pluginError({ code: "CSP311", message: `registryConfig(${registry.id}): give typeField, objectIdField or typeKey so the dry run can find the part.` });
  }
  const schema = z.record(z.string(), z.unknown());
  const hint: RegistryConfigHint = {
    registry: registry.id,
    mode,
    ...(secretsKept ? { secretsKept } : {}),
    ...(validatedByOwner ? { validatedByOwner } : {}),
    ...(typeField === undefined ? {} : { typeField }),
    ...(objectIdField === undefined ? {} : { objectIdField }),
    ...(typeKey === undefined ? {} : { typeKey }),
  };
  configRegistry.add(schema, { "x-registry-config": hint });
  return schema;
}

/** The registry-config hint of a schema (unwrapping optional/default), if any. */
export function getRegistryConfigHint(
  schema: z.ZodTypeAny,
): RegistryConfigHint | undefined {
  return getConfigMeta(schema)?.["x-registry-config"];
}

// ----------------------------------------------------------------------------
// Built-in field kinds
// ----------------------------------------------------------------------------

/** Text formats checked when the field loses focus. */
export type TextFormat = "url" | "email" | "regex";

function textSchema(format: TextFormat | undefined): z.ZodString {
  const base = z.string();
  if (format === "url") return base.check(z.url());
  if (format === "email") return base.check(z.email());
  if (format === "regex") {
    return base.refine(isValidRegex, { message: "Enter a valid regular expression." });
  }
  return base;
}

function isValidRegex(value: string): boolean {
  try {
    new RegExp(value);
    return true;
  } catch {
    return false;
  }
}

/** Options of {@link field.duration}. */
export interface DurationFieldUi<S extends DurationStorageUnit | "object"> extends FieldUi {
  /** How the value is stored. Matches the existing stored data, so nothing migrates. */
  storedAs: S;
  /** Quick picks, e.g. `["30s", "1m", "5m", "15m", "1h"]`. */
  presets?: readonly DurationLiteral[];
  /** Smallest allowed value, e.g. `"30s"`. */
  min?: DurationLiteral;
  /** Largest allowed value, e.g. `"24h"`. */
  max?: DurationLiteral;
  /**
   * The stored number is a whole number of `storedAs` units (an existing
   * `.int()` column such as `retentionDays` or `windowMinutes`). `ms` storage
   * is always whole. Ignored for `storedAs: "object"`.
   */
  integer?: boolean;
}

function durationSchema<S extends DurationStorageUnit | "object">(
  ui: DurationFieldUi<S>,
): S extends "object" ? z.ZodType<DurationObject> : z.ZodNumber {
  const minMs = ui.min === undefined ? undefined : requireDurationLiteral(ui.min);
  const maxMs = ui.max === undefined ? undefined : requireDurationLiteral(ui.max);
  for (const preset of ui.presets ?? []) requireDurationLiteral(preset);
  const outOfRange =
    rangeMessage({
      ...(minMs === undefined ? {} : { min: formatDuration({ ms: minMs }) }),
      ...(maxMs === undefined ? {} : { max: formatDuration({ ms: maxMs }) }),
      thing: "a time",
    }) ?? "Enter a time.";
  let schema: z.ZodTypeAny;
  if (ui.storedAs === "object") {
    schema = DurationObjectSchema.superRefine((value, ctx) => {
      const ms =
        "seconds" in value
          ? value.seconds * 1000
          : "minutes" in value
            ? value.minutes * 60_000
            : value.hours * 3_600_000;
      if (minMs !== undefined && ms < minMs) ctx.addIssue({ code: "custom", message: outOfRange });
      if (maxMs !== undefined && ms > maxMs) ctx.addIssue({ code: "custom", message: outOfRange });
    });
  } else {
    const unitMs = DURATION_UNIT_MS[ui.storedAs as DurationStorageUnit];
    let number = z.number().nonnegative();
    if (ui.storedAs === "ms") number = number.int();
    else if (ui.integer) {
      const unitName = DURATION_UNIT_LABELS[ui.storedAs as DurationStorageUnit].many;
      number = number.int({ message: `Enter a whole number of ${unitName}.` });
    }
    if (minMs !== undefined) number = number.min(minMs / unitMs, { message: outOfRange });
    if (maxMs !== undefined) number = number.max(maxMs / unitMs, { message: outOfRange });
    schema = number;
  }
  return withUi({
    schema,
    ui,
    hints: {
      "x-duration": {
        storedAs: ui.storedAs,
        ...(ui.presets === undefined ? {} : { presets: [...ui.presets] }),
        ...(ui.min === undefined ? {} : { min: ui.min }),
        ...(ui.max === undefined ? {} : { max: ui.max }),
      },
    },
  }) as S extends "object" ? z.ZodType<DurationObject> : z.ZodNumber;
}

function enumSchema<const T extends readonly [string, ...string[]]>(
  values: T,
  ui: FieldUi & {
    labels: { readonly [K in T[number]]: FieldEnumLabel | string };
    style?: "select" | "segmented" | "cards";
    destination?: boolean;
  },
): z.ZodEnum<{ [K in T[number]]: K }> {
  const labels: Record<string, FieldEnumLabel> = {};
  for (const value of values) {
    const entry = (ui.labels as Record<string, FieldEnumLabel | string>)[value];
    labels[value] = typeof entry === "string" ? { label: entry } : entry;
  }
  return withUi({
    schema: z.enum(values as unknown as [T[number], ...T[number][]]),
    ui,
    hints: {
      "x-enum-labels": labels,
      ...(ui.style === undefined ? {} : { "x-enum-style": ui.style }),
      ...(ui.destination ? { "x-destination": true } : {}),
    },
  }) as unknown as z.ZodEnum<{ [K in T[number]]: K }>;
}

/** Options of {@link field.resource}. */
export interface ResourceFieldUi extends FieldUi {
  /** The branded resource type (`fooResource.type`): a wrong type does not compile. */
  type: ResourceType;
  /** What the person must be able to do with a resource for it to be offered. */
  action: "read" | "manage";
  /**
   * Sibling field holding the parent id(s) to search within (the type's
   * inheritance parent, e.g. `"systemId"` for health checks): only resources
   * linked to that parent are offered. See `FieldResourceHint.within`.
   */
  within?: string;
}

function resourceSchema(ui: ResourceFieldUi & { multiple: true }): z.ZodArray<z.ZodString>;
function resourceSchema(ui: ResourceFieldUi & { multiple?: false }): z.ZodString;
function resourceSchema(
  ui: ResourceFieldUi & { multiple?: boolean },
): z.ZodString | z.ZodArray<z.ZodString> {
  const { type, action, multiple, within, ...rest } = ui;
  const hint = {
    "x-resource": {
      type,
      action,
      ...(multiple ? { multiple: true } : {}),
      ...(within === undefined ? {} : { within }),
    },
  } satisfies ConfigMeta;
  // Ids are bounded like every other resource id (`ResourceIdSchema`), so a
  // contract built from the form passes `check:input-bounds`.
  const id = () => z.string().min(1).max(MAX_RESOURCE_ID_CHARS);
  if (multiple) {
    return withUi({ schema: z.array(id()), ui: rest, hints: hint });
  }
  return withUi({ schema: id(), ui: rest, hints: hint });
}

/**
 * The built-in field kinds. Each returns a zod schema (add `.optional()` /
 * `.default()` as usual) whose hints the form, the AI and GitOps read.
 *
 * @example
 * ```ts
 * export const pingConfig = defineForm(
 *   z.object({
 *     host: field.text({ label: "Host", placeholder: "example.com", section: "target" }),
 *     timeoutMs: field.duration({
 *       label: "Timeout", storedAs: "ms", presets: ["1s", "5s", "30s"],
 *       min: "100ms", max: "5m", section: "target", advanced: true,
 *     }).default(5000),
 *     system: field.resource({ label: "System", type: catalogResourceTypes.system, action: "read" }),
 *   }),
 *   { sections: [{ id: "target", title: "What to check" }] },
 * );
 * ```
 */
export const field = {
  /** Single-line text. `format` adds a url / email / regex check (shown on blur). */
  text: (
    ui: FieldUi & {
      format?: TextFormat;
      minLength?: number;
      maxLength?: number;
      templatable?: boolean;
      destination?: boolean;
    } = {},
  ): z.ZodString => {
    let schema = textSchema(ui.format);
    if (ui.minLength !== undefined) schema = schema.min(ui.minLength);
    if (ui.maxLength !== undefined) schema = schema.max(ui.maxLength);
    return withUi({
      schema,
      ui,
      hints: {
        ...(ui.templatable ? { "x-templatable": true } : {}),
        ...(ui.destination ? { "x-destination": true } : {}),
      },
    });
  },

  /** Multi-line text. */
  textarea: (ui: FieldUi & { maxLength?: number } = {}): z.ZodString =>
    withUi({
      schema: ui.maxLength === undefined ? z.string() : z.string().max(ui.maxLength),
      ui,
      hints: { "x-multiline": true },
    }),

  /** A number, optionally with a unit and bounds. Not for durations: use `duration`. */
  number: (
    ui: FieldUi & { unit?: string; min?: number; max?: number; integer?: boolean } = {},
  ): z.ZodNumber => {
    let schema = z.number();
    if (ui.integer) schema = schema.int();
    if (ui.min !== undefined) schema = schema.min(ui.min);
    if (ui.max !== undefined) schema = schema.max(ui.max);
    return withUi({
      schema,
      ui,
      hints: ui.unit === undefined ? {} : { "x-unit": ui.unit },
    });
  },

  /** A percentage from 0 to 100. */
  percent: (ui: FieldUi = {}): z.ZodNumber =>
    withUi({ schema: z.number().min(0).max(100), ui, hints: { "x-unit": "%" } }),

  /** An on/off switch. */
  boolean: (ui: FieldUi = {}): z.ZodBoolean => withUi({ schema: z.boolean(), ui }),

  /** A color (hex). */
  color: (ui: FieldUi = {}): z.ZodString =>
    withUi({ schema: z.string(), ui, hints: { "x-color": true } }),

  /**
   * A duration, edited as one value with presets and a custom "number + unit",
   * STORED as before: a number in `storedAs` (`ms`, `s`, `min`, `h`, `d`) or the
   * single-unit object (`storedAs: "object"`). `min` / `max` are enforced by the
   * schema (server and browser) and shown by the input.
   */
  duration: durationSchema,

  /** One of fixed values, each with a label people read (required). */
  enum: enumSchema,

  /**
   * A secret: write-only, encrypted at rest, never read back. On edit the form
   * offers keep / replace / clear; with `allowReference` it can also pick a
   * stored secret (`${{ secrets.NAME }}`). `id` is the stable extraction id.
   */
  secret: (ui: FieldUi & { id?: string; allowReference?: boolean } = {}): z.ZodString => {
    const { id, allowReference, ...rest } = ui;
    return withUi({
      schema: secret(id === undefined ? {} : { id }),
      ui: rest,
      hints: allowReference ? { "x-secret-reference": true } : {},
    });
  },

  /** Code in one or more languages (a code editor with a language switch). */
  code: (
    ui: FieldUi & { languages: readonly [EditorType, ...EditorType[]]; testable?: boolean },
  ): z.ZodString =>
    withUi({
      schema: z.string(),
      ui,
      hints: {
        "x-editor-types": [...ui.languages],
        ...(ui.testable ? { "x-script-testable": true } : {}),
      },
    }),

  /** A record of string keys to string values (headers, labels, env). */
  keyValue: (
    ui: FieldUi & { keyLabel?: string; valueLabel?: string } = {},
  ): z.ZodRecord<z.ZodString, z.ZodString> =>
    withUi({
      schema: z.record(z.string(), z.string()),
      ui,
      hints: {
        "x-key-value": {
          ...(ui.keyLabel === undefined ? {} : { keyLabel: ui.keyLabel }),
          ...(ui.valueLabel === undefined ? {} : { valueLabel: ui.valueLabel }),
        },
      },
    }),

  /**
   * The id (or, with `multiple`, ids) of a team-scopable resource. The picker
   * searches on the server and offers only what the person may `read` or
   * `manage` (`auth.pickResources`); an existing selection stays visible.
   */
  resource: resourceSchema,

  /** A value picked from a named, non-entity options list. */
  options: (
    resolver: OptionsResolverRef,
    ui: FieldUi & {
      dependsOn?: readonly string[];
      searchable?: boolean;
      style?: "select" | "catalog";
    } = {},
  ): z.ZodString =>
    withUi({
      schema: z.string(),
      ui,
      hints: {
        "x-options-resolver": resolver.id,
        ...(ui.dependsOn === undefined ? {} : { "x-depends-on": [...ui.dependsOn] }),
        ...(ui.searchable ? { "x-searchable": true } : {}),
        ...(ui.style === undefined ? {} : { "x-options-style": ui.style }),
      },
    }),

  /**
   * An IANA time zone such as `Europe/Berlin`: a list in the form, prefilled
   * with the zone of the browser filling it in.
   */
  timeZone: (ui: FieldUi): z.ZodString =>
    withUi({
      schema: z
        .string()
        .max(64)
        .refine((value) => isTimeZone(value), "Use an IANA time zone"),
      ui,
      hints: { "x-time-zone": true },
    }),

  /** A plugin-defined kind (see {@link defineFieldKind}). */
  custom: <T>(
    kind: FieldKind<T>,
    ui: FieldUi & { options?: Record<string, unknown> } = {},
  ): z.ZodType<T> => {
    const { options, ...rest } = ui;
    return withUi({
      // A fresh schema instance per field, so hints never leak between fields.
      schema: kind.valueSchema.clone() as z.ZodType<T>,
      ui: rest,
      hints: {
        "x-field-kind": kind.id,
        ...(options === undefined ? {} : { "x-field-options": options }),
      },
    });
  },

  /** Apply UI hints to any existing schema (a nested object, an array, ...). */
  ui: <T extends z.ZodTypeAny>(schema: T, ui: FieldUi): T => withUi({ schema, ui }),
};

// ----------------------------------------------------------------------------
// Forms
// ----------------------------------------------------------------------------

/** A form: a zod object plus its sections and plain-language summary. */
export interface FormDefinition<S extends z.ZodObject = z.ZodObject> {
  readonly schema: S;
  readonly sections: readonly FormSection[];
  /**
   * The plain-language line shown above Save (and reused by an AI confirm
   * card), e.g. "Checks https://example.com every minute".
   */
  readonly summary?: (value: z.infer<S>) => string;
  /** The JSON Schema served to the browser and to agents (with every hint). */
  toJsonSchema(): Record<string, unknown>;
}

/**
 * Declare a form over a zod object: its sections (in order) and an optional
 * summary. Throws when a field names a section that is not declared, so a
 * typo fails at module load instead of silently landing in the first section.
 *
 * @example
 * ```ts
 * const connectionSchema = z.object({
 *   baseUrl: field.text({ label: "Base URL", format: "url", section: "connection" }),
 *   token: field.secret({ label: "Token", section: "auth" }),
 * });
 * export const connectionForm = defineForm(connectionSchema, {
 *   sections: [
 *     { id: "connection", title: "Connection" },
 *     { id: "auth", title: "Authentication", description: "How Checkstack signs in." },
 *   ],
 *   summary: (value) => `Connects to ${value.baseUrl}`,
 * });
 * ```
 */
export function defineForm<S extends z.ZodObject>(
  schema: S,
  {
    sections = [],
    summary,
  }: {
    sections?: readonly FormSection[];
    summary?: (value: z.infer<S>) => string;
  } = {},
): FormDefinition<S> {
  const declared = new Set(sections.map((section) => section.id));
  if (declared.size !== sections.length) {
    throw pluginError({ code: "CSP311", message: "defineForm: section ids must be unique." });
  }
  const problems: string[] = [];
  for (const [key, child] of Object.entries(schema.shape)) {
    const meta = getConfigMeta(child as z.ZodTypeAny);
    const section = meta?.["x-section"];
    if (section !== undefined && !declared.has(section)) {
      problems.push(`field "${key}" names undeclared section "${section}"`);
    }
    const within = meta?.["x-resource"]?.within;
    if (within !== undefined && (within === key || !(within in schema.shape))) {
      problems.push(`field "${key}" searches within unknown field "${within}"`);
    }
  }
  if (problems.length > 0) {
    throw pluginError({ code: "CSP311", message: `defineForm: ${problems.join("; ")}. Declared sections: ${[...declared].join(", ") || "none"}.` });
  }
  if (sections.length > 0) {
    configRegistry.add(schema, {
      ...getConfigMeta(schema),
      "x-sections": sections.map((section) => ({ ...section })),
    });
  }
  return {
    schema,
    sections,
    ...(summary === undefined ? {} : { summary }),
    toJsonSchema: () => toJsonSchema(schema),
  };
}

// ----------------------------------------------------------------------------
// Built-in kinds as typed references (for renderer overrides)
// ----------------------------------------------------------------------------

/**
 * The built-in kinds a form renders, as typed {@link FieldKind}s. A plugin may
 * contribute a renderer for one of them with a higher rank through
 * `FieldRendererSlot` (the JSON Forms "tester rank" idea). `resource` has no
 * renderer in `@checkstack/ui` (it needs the auth plugin's caller-scoped
 * search); `auth-frontend` contributes it.
 */
export const BUILTIN_FIELD_KINDS = {
  resource: registerFieldKind({
    id: "resource",
    valueSchema: z.union([z.string(), z.array(z.string())]),
    fallback: "text",
  }),
  duration: registerFieldKind({
    id: "duration",
    valueSchema: z.union([z.number(), DurationObjectSchema]),
    fallback: "json",
  }),
  secret: registerFieldKind({ id: "secret", valueSchema: z.string(), fallback: "text" }),
  keyValue: registerFieldKind({
    id: "key-value",
    valueSchema: z.record(z.string(), z.string()),
    fallback: "json",
  }),
} as const;

/**
 * The kind id a JSON Schema field node renders as: its `x-field-kind`, else the
 * built-in kind its hints select, else `undefined` (a plain JSON Schema type).
 */
export function fieldKindOf(node: Readonly<Record<string, unknown>>): string | undefined {
  const custom = node["x-field-kind"];
  if (typeof custom === "string") return custom;
  if (node["x-resource"] !== undefined) return BUILTIN_FIELD_KINDS.resource.id;
  if (node["x-duration"] !== undefined && node["x-duration"] !== false) {
    return BUILTIN_FIELD_KINDS.duration.id;
  }
  if (node["x-key-value"] !== undefined) return BUILTIN_FIELD_KINDS.keyValue.id;
  if (node["x-secret"] === true) return BUILTIN_FIELD_KINDS.secret.id;
  return undefined;
}
