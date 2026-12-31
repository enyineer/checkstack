import { sharedState } from "./shared-state";
import { pluginError } from "./plugin-errors";
import { z } from "zod";

import type { EditorType } from "./types";

/**
 * Metadata type for configuration schemas.
 * Provides autocompletion for `.meta()` calls on config fields.
 */
export interface ConfigMeta {
  /**
   * Mark as a secret field (password input, encrypted storage, redacted in UI).
   * Set it through {@link secret}; `configString` rejects it.
   */
  "x-secret"?: boolean;
  /**
   * Stable, unique-within-schema identifier for a secret that is EXTRACTED into
   * the internal secret store (the config-secret extraction channel used by
   * health-check strategies/collectors and integration connections). The
   * internal secret is keyed by this id, NOT by the field's name/position, so
   * renaming or moving the field never strands the stored value.
   *
   * Set it with `secret({ id })`. Omit the id and the framework derives it
   * from the field path when the schema is registered on the extraction
   * channel (see {@link validateSecretIds}); settings schemas never need one.
   */
  "x-secret-id"?: string;
  /** An IANA time zone, picked from a list and prefilled with the browser's. */
  "x-time-zone"?: boolean;
  /** Mark as a color field (color picker input) */
  "x-color"?: boolean;
  /** Mark as hidden (auto-populated, not shown in forms) */
  "x-hidden"?: boolean;
  /** Name of the resolver function for dynamic options dropdown */
  "x-options-resolver"?: string;
  /**
   * How resolved options render: a compact `select` (default) or a browsable
   * `catalog` modal that shows each option's description (use when a label
   * alone is not enough to choose, e.g. an AI skill picker).
   */
  "x-options-style"?: "select" | "catalog";
  /** Field names this field depends on (triggers refetch when they change) */
  "x-depends-on"?: string[];
  /** If true, renders a searchable/filterable dropdown */
  "x-searchable"?: boolean;
  /**
   * Conditionally hide this field based on sibling field values.
   * Keys are sibling field names, values are arrays of values that trigger hiding.
   * The field is hidden when any condition matches.
   * @example { authMode: ["datacenter"] } — hides this field when authMode is "datacenter"
   */
  "x-hidden-when"?: Record<string, string[]>;
  /**
   * Available editor types for this field. Renders a dropdown to select editor mode.
   * When templateProperties are provided to DynamicForm, autocomplete works in all types.
   * - "none": Field is disabled/empty
   * - "raw": Multi-line textarea
   * - "json": CodeEditor with JSON syntax highlighting
   * - "formdata": Key/value pair editor (URL-encoded)
   */
  "x-editor-types"?: EditorType[];
  /**
   * Mark this field as an inline script that can be tested in-UI. When the
   * editor renders the field (via `MultiTypeEditorField`) and the owning
   * page supplies a `scriptTestRenderer`, a test panel appears beneath the
   * editor so operators can run the script against a sample context.
   */
  "x-script-testable"?: boolean;
  /**
   * Mark a record field as a secret -> env mapping
   * (`{ ENV_NAME: "${{ secrets.NAME }}" }`). The editor renders a
   * dedicated key (env name) + secret-name picker, with the available
   * names supplied to `DynamicForm` via `secretNames` (from the secrets
   * plugin's `listSecretNames`). Without the marker the record falls back
   * to the plain JSON editor.
   */
  "x-secret-env"?: boolean;
  /**
   * Mark a string field as templatable. Its value is rendered through the
   * template engine (`{{ environment.* }}` / `{{ check.* }}` /
   * `{{ system.* }}`) at execute time, per resolved environment, BEFORE the
   * collector reads it. ONLY `x-templatable` fields are rendered; every other
   * field is passed through verbatim (so a literal `{{` in a non-templatable
   * field is never touched).
   *
   * A field MUST NOT carry both `x-secret` (or `x-secret-env`) and
   * `x-templatable` — secrets and templating are resolved in separate ordered
   * passes (secrets first) and must never combine. This is enforced at load
   * time via {@link assertNoSecretTemplatableConflict}.
   */
  "x-templatable"?: boolean;
  /**
   * Mark a field as defining WHERE a probe connects or sends credentials
   * (a host, URL, base URL, port, proxy URL, ...). Pure metadata: it changes
   * nothing at run time. The health-check update path uses it to refuse an
   * edit that redirects a check to a new destination while silently keeping a
   * stored `x-secret` value (blank = keep existing), unless the caller may use
   * secrets (global manage, `secrets.secret.use.manage`, or a service). Mark
   * every destination-defining field of a schema that also has secret fields.
   */
  "x-destination"?: boolean;
  /**
   * Like `x-destination`, for an address the collector renders itself while it
   * runs (the URL of a flow step). The stored-secret rule treats a change of it
   * as a changed destination. The execution engine does NOT compare it with the
   * allowed hosts, because it would only see the unrendered template: the
   * collector has to compare every address it connects to.
   */
  "x-step-destination"?: boolean;
  /**
   * Rich help shown behind an "i" button next to the field's label in the
   * config form: what the field does, how it works, an example and a docs
   * path (below the docs root). Prefer it over a long `.describe()` when the
   * explanation needs more than one sentence. The same object reaches AI
   * agents through the served JSON Schema.
   */
  "x-help"?: {
    summary: string;
    details?: string;
    example?: string;
    docsPath?: string;
  };
  // --------------------------------------------------------------------------
  // Field system hints (set through `field.*` / `defineForm`, see field.ts).
  // Every one is plain data, so it reaches the browser and AI agents through
  // the served JSON Schema unchanged.
  // --------------------------------------------------------------------------
  /** Id of the form section the field belongs to (declared by `defineForm`). */
  "x-section"?: string;
  /** Show the field under its section's "More options" disclosure. */
  "x-advanced"?: boolean;
  /** Position within its section (lower first); unordered fields follow in key order. */
  "x-order"?: number;
  /** Example text shown inside an empty input. Not a default and not help. */
  "x-placeholder"?: string;
  /**
   * Message keys (`defineMessages`) of the field's translatable texts, set when
   * `FieldUi` was given a message ref instead of a plain string. The served
   * `title` / `description` / `x-placeholder` / `x-help.summary` stay resolved
   * English strings; a translation provider looks the key up by slot.
   */
  "x-messages"?: {
    title?: string;
    description?: string;
    placeholder?: string;
    help?: string;
  };
  /** Preferred input width. */
  "x-width"?: "sm" | "md" | "full";
  /** Labels (and optional descriptions) of an enum's values, keyed by value. */
  "x-enum-labels"?: Record<string, FieldEnumLabel>;
  /** How an enum renders: a select (default), a segmented control or cards. */
  "x-enum-style"?: "select" | "segmented" | "cards";
  /** The unit shown next to a number input (e.g. `%`, `MB`, `requests`). */
  "x-unit"?: string;
  /** Render a multi-line text area. */
  "x-multiline"?: boolean;
  /**
   * Duration field. `true` is the legacy object-form marker; the object form
   * names how the value is stored plus presets and bounds (see `field.duration`).
   */
  "x-duration"?: boolean | FieldDurationHint;
  /** A secret field that may also take a stored secret reference (`${{ secrets.NAME }}`). */
  "x-secret-reference"?: boolean;
  /** Key-value record editor labels (see `field.keyValue`). */
  "x-key-value"?: { keyLabel?: string; valueLabel?: string };
  /** Resource picker over a team-scopable resource type (see `field.resource`). */
  "x-resource"?: FieldResourceHint;
  /** A plugin-defined field kind (see `defineFieldKind` / `field.custom`). */
  "x-field-kind"?: string;
  /** Options handed to the renderer of an `x-field-kind`. */
  "x-field-options"?: Record<string, unknown>;
  /** Sections of a form, on the root object (see `defineForm`). */
  "x-sections"?: FormSection[];
  /**
   * An opaque config validated against a registered plugin part's schema
   * (see `registryConfig`). The AI dry run uses it to validate the inner config.
   */
  "x-registry-config"?: RegistryConfigHint;
}

/** Label of one enum value (see `field.enum`). */
export interface FieldEnumLabel {
  label: string;
  description?: string;
}

/** Duration hint as served in JSON Schema (see `field.duration`). */
export interface FieldDurationHint {
  /** How the value is stored: a number in one unit, or the single-unit object. */
  storedAs: "ms" | "s" | "min" | "h" | "d" | "object";
  /** Quick picks shown beside the input, as duration literals (`"30s"`, `"5m"`). */
  presets?: string[];
  /** Smallest allowed duration, as a literal. */
  min?: string;
  /** Largest allowed duration, as a literal. */
  max?: string;
}

/** Resource picker hint as served in JSON Schema (see `field.resource`). */
export interface FieldResourceHint {
  /** Qualified resource type, e.g. `catalog.system`. */
  type: string;
  /** What the caller must be able to do with an offered resource. */
  action: "read" | "manage";
  /** The value is an array of ids (multi-select). */
  multiple?: boolean;
  /**
   * Name of the sibling form field holding the parent id (or ids) to search
   * within: only resources linked to that parent through the type's
   * inheritance edge are offered (e.g. the health checks assigned to the
   * picked system). Nothing is offered until the parent is picked.
   */
  within?: string;
}

/** One section of a form (see `defineForm`). */
export interface FormSection {
  id: string;
  title: string;
  description?: string;
}

/** Registry-config hint as served in JSON Schema (see `registryConfig`). */
export interface RegistryConfigHint {
  /** Id of the config registry (`defineConfigRegistry`). */
  registry: string;
  /** Dotted path, from the procedure input root, of the field naming the part's type. */
  typeField?: string;
  /** Dotted path, from the input root, of the id of an existing object whose type applies. */
  objectIdField?: string;
  /**
   * Key of a SIBLING field (in the same object as the config) naming the
   * part's type. Use it for configs inside array items, e.g. the blocks of a
   * status page layout (`{ type, config }`), where no single input path holds
   * the type.
   */
  typeKey?: string;
  /**
   * `replace`: the value is the whole config (omitted secret fields may keep
   * their stored value on update). `patch`: only the fields sent change.
   */
  mode: "replace" | "patch";
  /**
   * The procedure updates an existing object and keeps the stored value of a
   * secret field the config omits, so a missing secret is not an issue.
   */
  secretsKept?: boolean;
  /**
   * The owner checks the config itself (it needs the stored object, or the
   * config may hold templates), so the generated dry run does not. The marker
   * then only says whose schema applies, which is how the assistant knows the
   * secrets in it.
   */
  validatedByOwner?: boolean;
}

/**
 * Registry for config schema metadata. Shared by every copy of this package in
 * the process: a plugin that carries its own copy still registers its secret
 * markers where the platform reads them.
 * Used by schema-utils.ts and config-service.ts for field detection.
 */
export const configRegistry = sharedState({
  key: "common.configRegistry",
  create: () => z.registry<ConfigMeta>(),
});

/**
 * THE lookup of a schema's own markers (`x-secret`, `x-secret-id`, every other
 * hint). Every read goes through here: `getConfigMeta`, `isSecretSchema`,
 * `getSecretId` and, through them, the walk that encrypts, redacts and merges
 * stored secrets. Where the markers live (which registry, shared by which
 * copies of this package) is decided in this one place.
 */
export function readConfigMarkers(schema: z.ZodTypeAny): ConfigMeta | undefined {
  return configRegistry.get(schema);
}

/** {@link ConfigMeta} without the secret markers: those are set by {@link secret}. */
export type PlainConfigMeta = Omit<ConfigMeta, "x-secret" | "x-secret-id">;

// ============================================================================
// SCHEMA UNWRAPPING - Handle Optional/Default/Nullable wrappers
// ============================================================================

/**
 * Unwraps a Zod schema to get the inner schema, handling:
 * - ZodOptional
 * - ZodDefault / ZodPrefault
 * - ZodNullable
 * - ZodReadonly / ZodCatch
 * - ZodPipe (`.transform()`, `z.preprocess()`): the side that carries a shape
 *
 * Loops so that multi-level wrappers (e.g. `.optional().default()`) are fully
 * peeled — a single-pass strip misses the inner wrapper and causes
 * `getConfigMeta` to return `undefined` for deeply-wrapped `x-templatable`
 * fields.
 */
function unwrapSchema(schema: z.ZodTypeAny): z.ZodTypeAny {
  let current = schema;
  for (;;) {
    const inner = peelOnce(current);
    if (inner === current) return current;
    current = inner;
  }
}

/**
 * Get config metadata for a schema.
 * Automatically unwraps Optional/Default/Nullable wrappers.
 *
 * Metadata registered on a wrapper (e.g. `withConfigMeta` applied to a helper
 * that already returns `.default(...)`, such as `requestTimeoutMs()`) is merged
 * over the inner schema's metadata, outermost wins, so it is never dropped.
 */
export function getConfigMeta(schema: z.ZodTypeAny): ConfigMeta | undefined {
  const wrapperMetas: ConfigMeta[] = [];
  let current = schema;
  for (;;) {
    const next = peelOnce(current);
    if (next === current) break;
    const meta = readConfigMarkers(current);
    if (meta) wrapperMetas.push(meta);
    current = next;
  }
  const inner = readConfigMarkers(current);
  if (wrapperMetas.length === 0) return inner;
  // Outermost wins: apply inner first, then wrappers from innermost outwards.
  let merged: ConfigMeta = { ...inner };
  for (const meta of wrapperMetas.toReversed()) {
    merged = { ...merged, ...meta };
  }
  return merged;
}

/** Strip exactly one wrapper, or return the schema itself when it is none. */
function peelOnce(schema: z.ZodTypeAny): z.ZodTypeAny {
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) {
    return schema.unwrap() as z.ZodTypeAny;
  }
  if (
    schema instanceof z.ZodDefault ||
    schema instanceof z.ZodPrefault ||
    schema instanceof z.ZodReadonly ||
    schema instanceof z.ZodCatch
  ) {
    return schema.def.innerType as z.ZodTypeAny;
  }
  if (schema instanceof z.ZodPipe) {
    // `.transform()` keeps its input side, `z.preprocess()` its output side.
    // Two real schemas piped together are both walked by whoever descends.
    if (schema.def.out instanceof z.ZodTransform) {
      return schema.def.in as z.ZodTypeAny;
    }
    if (schema.def.in instanceof z.ZodTransform) {
      return schema.def.out as z.ZodTypeAny;
    }
  }
  return schema;
}

/**
 * Check if a schema has secret metadata.
 */
export function isSecretSchema(schema: z.ZodTypeAny): boolean {
  return getConfigMeta(schema)?.["x-secret"] === true;
}

/**
 * The stable extraction id of a secret field, or `undefined` when the field is
 * not an extraction-channel secret (a `secret()` without an id
 * has none). Declared via {@link secret}.
 */
export function getSecretId(schema: z.ZodTypeAny): string | undefined {
  return getConfigMeta(schema)?.["x-secret-id"];
}

/**
 * Check if a schema is marked as a destination field (`x-destination`): it
 * defines where a probe connects or sends its credentials.
 */
export function isDestinationSchema(schema: z.ZodTypeAny): boolean {
  return getConfigMeta(schema)?.["x-destination"] === true;
}

/**
 * Check if a schema holds an address that receives the check's credentials but
 * is rendered by the collector itself (`x-step-destination`).
 */
export function isStepDestinationSchema(schema: z.ZodTypeAny): boolean {
  return getConfigMeta(schema)?.["x-step-destination"] === true;
}

// ============================================================================
// TYPED ZOD CONFIG - Uses .register() directly instead of overriding .meta()
// ============================================================================

/**
 * Create a config string field with typed metadata.
 * Registers metadata in configRegistry for detection by schema-utils and config-service.
 *
 * @example
 * ```typescript
 * import { configString } from "@checkstack/common";
 *
 * const schema = z.object({
 *   apiToken: secret().describe("API Token"),
 *   projectKey: configString({
 *     "x-options-resolver": "projectOptions",
 *     "x-depends-on": ["connectionId"],
 *   }),
 * });
 * ```
 */
export function configString(meta: PlainConfigMeta) {
  const schema = z.string();
  schema.register(configRegistry, meta);
  return schema;
}

/**
 * Metadata for {@link secret}: every field of {@link ConfigMeta} except the
 * secret markers (set for you), plus an OPTIONAL stable `id`.
 */
export type SecretMeta = PlainConfigMeta & {
  /**
   * Stable id for this secret's extracted value, UNIQUE within the enclosing
   * config schema. Only the extraction channel (a schema registered on a health
   * check strategy, integration provider, ...) uses it: the internal secret is
   * keyed by it, so renaming or moving the field never strands the stored
   * value. Omit it and the id is the field path (`auth.password`); set it when
   * the field may be renamed or when it already ships under another key.
   */
  id?: string;
};

/**
 * THE secret schema marker. Declare every secret string with it, wherever the
 * schema is used; the framework picks the channel from where the schema is
 * registered:
 *
 * - a settings definition (`defineSettings`) or a config read through the
 *   config store: encrypted in place at rest;
 * - a registry definition (health check strategy, integration provider, ...):
 *   extracted into the internal secret store, keyed by the field's `id`;
 * - any `${{ secrets.NAME }}` reference typed into the field resolves at run
 *   time on every channel.
 *
 * On every channel the value is encrypted at rest, never returned on a read
 * (redacted) and excluded from AI output.
 *
 * @example
 * ```typescript
 * const schema = z.object({
 *   password: secret().describe("SSH password"),
 *   token: secret({ id: "token" }).optional(),
 * });
 * ```
 */
export function secret(meta: SecretMeta = {}) {
  const { id, ...rest } = meta;
  const schema = z.string();
  schema.register(configRegistry, {
    ...rest,
    "x-secret": true,
    ...(id === undefined ? {} : { "x-secret-id": id }),
  });
  return schema;
}

/**
 * Prepare a schema for the EXTRACTION channel: every `x-secret` leaf gets a
 * stable, UNIQUE-within-the-schema `x-secret-id` (the one given to
 * {@link secret}, else the field path) and unsupported placements are
 * rejected. Call
 * at plugin registration so a misconfigured schema fails boot rather than
 * silently mis-keying (or orphaning) an extraction-channel secret at run time.
 * `label` names the schema in the error (e.g. the strategy/collector/provider
 * id). Sibling registration guard to {@link assertNoSecretTemplatableConflict}.
 */
export function validateSecretIds({
  schema,
  label,
}: {
  schema: z.ZodTypeAny;
  label: string;
}): void {
  // `seen` carries the ids declared on the path INTO the current node, so a
  // secret collides with a sibling/ancestor secret but NOT with one in a
  // parallel union branch (only one branch is ever populated at run time).
  //
  // `container` names an UNSUPPORTED enclosing composite (null = supported so
  // far). A config secret must sit at a fixed field of a plain object (any depth,
  // optionally inside a union); anything else is rejected at boot so it can never
  // reach - and be silently skipped by - the run-time extraction walk
  // (walkSecretFields). Two failure modes justify this:
  //   - array / record / tuple / map: the internal-secret key is
  //     keyParts(secretId) with NO element / dynamic-key index, so entries would
  //     collapse onto one stored value (and walkSecretFields never descends
  //     record/tuple/map at all).
  //   - intersection (z.intersection / .and()): neither this guard nor
  //     walkSecretFields descends it, so a secret inside would be persisted
  //     PLAINTEXT. (Use .extend() - which yields a plain ZodObject - instead.)
  // Rejecting a secret found under ANY of these keeps the boot guard and the
  // extraction walk in lock-step.
  const lazies = new Set<z.ZodTypeAny>();
  const walk = (
    node: z.ZodTypeAny,
    seen: Set<string>,
    container: string | null,
    path: string[],
  ): void => {
    const s = unwrapSchema(node);
    if (isSecretSchema(s)) {
      let id = getSecretId(s);
      if (!id && !container) {
        // No explicit id: the field path is the id (fixed object fields only).
        id = path.join(".");
        configRegistry.add(s, {
          ...getConfigMeta(s),
          "x-secret": true,
          "x-secret-id": id,
        });
      }
      if (!id) {
        throw pluginError({ code: "CSP308", message: `${label}: a secret field nested inside ${container} has no id. Give it one with secret({ id }).` });
      }
      if (container) {
        throw pluginError({ code: "CSP308", message: `${label}: x-secret-id "${id}" is nested inside ${container}. ` +
            `Extraction-channel secrets must sit at a fixed field of a plain ` +
            `object (optionally inside a union): the internal-secret key cannot ` +
            `address array / record / tuple / map entries, and the extraction ` +
            `walk does not descend an intersection, so the secret would collide ` +
            `or be left plaintext at rest. Use z.object / .extend() and lift the ` +
            `secret to a fixed field, or model repeated entries as separate scopes.` });
      }
      if (seen.has(id)) {
        throw pluginError({ code: "CSP308", message: `${label}: duplicate x-secret-id "${id}". Secret ids must be unique within a schema.` });
      }
      seen.add(id);
      return;
    }
    if (s instanceof z.ZodObject) {
      for (const [key, field] of Object.entries(
        s.shape as Record<string, z.ZodTypeAny>,
      )) {
        walk(field, seen, container, [...path, key]);
      }
      const catchall = s.def.catchall as z.ZodTypeAny | undefined;
      if (catchall) walk(catchall, seen, "a record / map", path);
      return;
    }
    // Unsupported composites: descend so a secret nested inside is FOUND and
    // rejected (the `.def` accessors are Zod-internal; cast matches the
    // `.element` / `.options` / `.shape` casts used throughout this walk).
    if (s instanceof z.ZodArray) {
      walk(s.element as z.ZodTypeAny, seen, "an array", path);
      return;
    }
    if (s instanceof z.ZodTuple) {
      for (const item of s.def.items as z.ZodTypeAny[]) {
        walk(item, seen, "a tuple", path);
      }
      return;
    }
    if (s instanceof z.ZodRecord || s instanceof z.ZodMap) {
      walk(s.def.keyType as z.ZodTypeAny, seen, "a record / map", path);
      walk(s.def.valueType as z.ZodTypeAny, seen, "a record / map", path);
      return;
    }
    if (s instanceof z.ZodIntersection) {
      // Both sides contribute fields to the same merged value; walkSecretFields
      // does not descend either, so any secret here is unsupported.
      walk(s.def.left as z.ZodTypeAny, seen, "an intersection (z.intersection / .and())", path);
      walk(s.def.right as z.ZodTypeAny, seen, "an intersection (z.intersection / .and())", path);
      return;
    }
    if (s instanceof z.ZodPipe) {
      for (const side of [s.def.in, s.def.out] as z.ZodTypeAny[]) {
        walk(side, new Set(seen), container, path);
      }
      return;
    }
    if (s instanceof z.ZodSet) {
      walk(s.def.valueType as z.ZodTypeAny, seen, "a set", path);
      return;
    }
    if (s instanceof z.ZodLazy) {
      // The depth of a recursive schema has no bound, so no fixed key exists.
      if (lazies.has(s)) return;
      lazies.add(s);
      walk(s.def.getter() as z.ZodTypeAny, seen, "a z.lazy schema", path);
      return;
    }
    if (s instanceof z.ZodDiscriminatedUnion || s instanceof z.ZodUnion) {
      // Fork per branch: each option sees the ancestor ids but is invisible to
      // its sibling branches, so two branches may reuse an id without clashing.
      for (const option of s.options as z.ZodTypeAny[]) {
        walk(option, new Set(seen), container, path);
      }
    }
  };
  walk(schema, new Set<string>(), null, []);
}

/**
 * Create a config number field with typed metadata.
 */
export function configNumber(meta: PlainConfigMeta) {
  const schema = z.number();
  schema.register(configRegistry, meta);
  return schema;
}

/**
 * Create a config boolean field with typed metadata.
 */
export function configBoolean(meta: PlainConfigMeta) {
  const schema = z.boolean();
  schema.register(configRegistry, meta);
  return schema;
}

/**
 * Attach config metadata to an existing schema (e.g. a `z.record`) and
 * return it. Use this when a field's base schema is defined elsewhere
 * (such as `secretEnvMappingSchema` from `@checkstack/secrets-common`) but
 * still needs editor metadata like `x-secret-env`.
 */
export function withConfigMeta<T extends z.ZodTypeAny>({
  schema,
  meta,
}: {
  schema: T;
  meta: PlainConfigMeta;
}): T {
  // The registry is typed `z.registry<ConfigMeta>()`, so registering the
  // meta is sound; the generic `T` confuses zod's conditional `.register`
  // overload, so register through the base schema type.
  (schema as z.ZodTypeAny).register(configRegistry, meta);
  return schema;
}
