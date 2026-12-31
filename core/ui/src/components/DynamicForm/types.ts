import type React from "react";
import type {
  TemplateProperty,
  ShellEnvVar,
  AcquireTypes,
  AcquiredTypeFile,
} from "../CodeEditor";
import type { TemplateCompletionProvider } from "../TemplateValueInput";
import type {
  EditorType,
  FieldDurationHint,
  FieldEnumLabel,
  FieldResourceHint,
  FormSection,
} from "@checkstack/common";

// Re-export types used by multi-type editor
export type { EditorType } from "./utils";
// Re-export `ShellEnvVar` so DynamicForm consumers don't have to import
// from two paths. The canonical definition lives in `../CodeEditor`.
export type { ShellEnvVar } from "../CodeEditor";
import type {
  JsonSchemaPropertyCore,
  JsonSchemaBase,
} from "@checkstack/common";
import type { FieldIssue } from "@checkstack/frontend-api";
import type { FieldHelpContent } from "../FieldHelp.logic";
import type { FieldErrorMap } from "./validation.logic";
import type { FieldProblem } from "./fieldMessages.logic";

/**
 * JSON Schema property with DynamicForm-specific x-* extensions for config rendering.
 * Uses the generic core type for proper recursive typing.
 */
export interface JsonSchemaProperty extends JsonSchemaPropertyCore<JsonSchemaProperty> {
  // Config-specific x-* extensions
  "x-secret"?: boolean; // Field contains sensitive data
  "x-suggest"?: "time-zone" | "language-tag"; // Free text with a searchable list of known values (IANA time zones, BCP 47 tags). Inferred from keys named timeZone/timezone/tz and locale/language.
  "x-color"?: boolean; // Field is a color picker
  "x-options-resolver"?: string; // Name of resolver function for dynamic options
  "x-options-style"?: "select" | "catalog"; // How resolved options render: a compact Select (default) or a browsable catalog modal showing each option's description
  "x-depends-on"?: string[]; // Field names this field depends on (triggers refetch)
  "x-hidden"?: boolean; // Field should be hidden in form (auto-populated)
  "x-time-zone"?: boolean; // An IANA time zone list, prefilled with the browser's zone
  "x-searchable"?: boolean; // Shows search input for filtering dropdown options
  "x-editor-types"?: EditorType[]; // Available editor types for multi-type input
  "x-hidden-when"?: Record<string, string[]>; // Conditionally hide based on sibling field values
  "x-duration"?: boolean | FieldDurationHint; // Render a DurationInput (`true` = single-unit object; the hint names the storage unit, presets and bounds)
  "x-script-testable"?: boolean; // Field is an inline script that can be tested in-UI
  "x-secret-env"?: boolean; // Record field is a secret -> env mapping (SecretEnvEditor)
  "x-help"?: FieldHelpContent; // Rich help (summary, details, example, docsPath) shown behind an "i" button next to the label
  "x-templatable"?: boolean; // String value is rendered through the template engine at run time
  // Field system hints (`field.*` / `defineForm` in @checkstack/common).
  "x-section"?: string; // Section id the field belongs to
  "x-advanced"?: boolean; // Under the section's "More options"
  "x-order"?: number; // Position within the section
  "x-placeholder"?: string; // Example text in an empty input
  "x-messages"?: { title?: string; description?: string; placeholder?: string; help?: string }; // Message keys of the translatable texts (a translation provider reads them)
  "x-width"?: "sm" | "md" | "full";
  "x-enum-labels"?: Record<string, FieldEnumLabel>; // Labels of enum values
  "x-enum-style"?: "select" | "segmented" | "cards";
  "x-unit"?: string; // Unit shown next to a number
  "x-multiline"?: boolean; // Multi-line text
  "x-secret-reference"?: boolean; // Secret may reference a stored secret
  "x-key-value"?: { keyLabel?: string; valueLabel?: string }; // Key-value record editor
  "x-resource"?: FieldResourceHint; // Resource picker (contributed renderer)
  "x-field-kind"?: string; // Plugin-defined field kind
  "x-field-options"?: Record<string, unknown>; // Options of a plugin-defined kind
  "x-sections"?: FormSection[]; // Sections, on the root
  examples?: unknown[]; // JSON Schema examples (shown as an example)
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  minItems?: number;
  maxItems?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
}

/**
 * Sample context used to preview the rendered output of `x-templatable`
 * string fields in the editor (e.g. `{ environment: { baseUrl: "..." } }`).
 * When supplied to DynamicForm, a "Preview" line appears below each
 * templatable field showing `renderTemplatePreview(value, context)` so authors
 * see the resolved value while editing. Shares the run-time render semantics
 * (see `@checkstack/template-engine`), so the preview never diverges.
 */
export type TemplatePreviewContext = Record<string, unknown>;

/**
 * Renders the inline script-test UI beneath a testable script field. The
 * owning feature page supplies this; it owns the RPC call + sample-context
 * state and typically renders a `ScriptTestPanel`. The form only decides
 * *where* it appears (below any `x-script-testable` field whose selected
 * editor type is a code language). Mirrors the callback-prop pattern used
 * by `optionsResolvers` / `templateCompletionProvider`.
 */
export type ScriptTestRenderer = (args: {
  /** The field's id (form key). */
  fieldId: string;
  /** Editor language currently selected in the field. */
  kind: "typescript" | "shell";
  /** Current script source in the field. */
  script: string;
  /**
   * The current value of the SIBLING secret→env mapping field (the field
   * annotated `x-secret-env` within the same config object as the script),
   * if any. DynamicForm locates it by the annotation — not by name — so the
   * test panel can inject `__SECRET_<NAME>__` placeholders (or the operator's
   * overrides) for the same secrets the real action declares. `undefined`
   * when the config has no `x-secret-env` field or it's empty.
   */
  secretEnv?: Record<string, string>;
}) => React.ReactNode;

/** Option returned by an options resolver */
export interface ResolverOption {
  value: string;
  label: string;
  /**
   * Optional longer description. Shown in the `catalog` options style (a
   * browsable modal of cards) so the operator can tell options apart by more
   * than their label. Ignored by the default `select` style.
   */
  description?: string;
}

/**
 * What a picker asks of a resolver beyond the form values: the text the user
 * typed (`query`), the page to fetch (`cursor`), the page size (`limit`), and
 * an `AbortSignal` that fires when the answer is no longer needed. A resolver
 * over a small fixed set may ignore all of it.
 */
export interface OptionsRequest {
  query?: string;
  cursor?: string;
  limit?: number;
  signal?: AbortSignal;
}

/** One page of resolved options. */
export interface OptionsResult {
  items: ResolverOption[];
  /** More options exist: request them with this as `cursor`. */
  nextCursor?: string;
  /** Cut at `limit` by a resolver that only filters by `query` (see `OptionsPage.truncated`). */
  truncated?: boolean;
}

/**
 * Function that resolves dynamic options, receives form values as context.
 * Returns the options (a plain array when the set is small and complete) or a
 * page of them.
 */
export type OptionsResolver = (
  formValues: Record<string, unknown>,
  request?: OptionsRequest,
) => Promise<ResolverOption[] | OptionsResult>;

/**
 * JSON Schema for config forms with DynamicForm-specific extensions.
 */
export type JsonSchema = JsonSchemaBase<JsonSchemaProperty> & {
  /** Sections of the form (`defineForm`), in order. */
  "x-sections"?: FormSection[];
};

/**
 * One named starter for a script editor language (e.g. "Return success",
 * "Fetch a URL and check JSON"). The first choice of a language seeds an
 * empty field; the rest are offered in the field's "Start from" menu while
 * the script is empty or still an unchanged starter.
 */
export interface StarterTemplateChoice {
  /** Stable id (unique within the language). */
  id: string;
  /** Sentence-case label shown in the menu. */
  label: string;
  /** Optional one-line hint. */
  description?: string;
  /** The script source the choice installs. */
  content: string;
}

/**
 * Starter templates per editor language. Used to populate empty
 * multi-type editor fields so users see a working example instead of a
 * blank canvas. Keyed by `EditorType` (e.g. "typescript", "shell"). A value
 * is either one starter string, or a list of named choices (the first one
 * seeds the empty field, all of them show in a "Start from" menu).
 */
export type EditorStarterTemplates = Partial<
  Record<EditorType, string | ReadonlyArray<StarterTemplateChoice>>
>;

export interface DynamicFormProps {
  schema: JsonSchema;
  value: Record<string, unknown>;
  /** Called when the person changes a field. Never called by the form itself. */
  onValueChange: (value: Record<string, unknown>) => void;
  /**
   * Called when the form opens on a value that lacks something the schema
   * knows: a default (a field a newer version added) or a fixed key. It gets a
   * function that fills them in. Apply it to your form value AND to the value
   * you compare it with, so opening a record is not a change:
   *
   * - `useEditorForm`: `(fill) => editor.fillDefaults((form) => ({ ...form, config: fill(form.config) }))`
   * - a plain `useState`: pass its setter, and the setter of the saved copy too.
   *
   * Nothing is saved by this; the filled values are stored with the next save
   * the person makes.
   */
  onDefaultsFilled: (
    fill: (value: Record<string, unknown>) => Record<string, unknown>,
  ) => void;
  /**
   * Called with every problem the form has right now, in the order of its
   * fields, whether it is shown or not. `fieldId` is the DOM id to jump to, so
   * a save bar can name the first problem and lead there.
   */
  onProblemsChange?: (problems: readonly FieldProblem[]) => void;
  /**
   * Optional callback when form validity changes.
   * Reports true if all required fields are filled.
   */
  onValidChange?: (isValid: boolean) => void;
  /**
   * Optional map of resolver names to functions that fetch dynamic options.
   * Referenced by x-options-resolver in schema properties.
   */
  optionsResolvers?: Record<string, OptionsResolver>;
  /**
   * Optional fingerprint of EXTERNAL state a resolver closes over that is NOT
   * part of this form's own `value` (and therefore invisible to `x-depends-on`,
   * which can only name sibling form fields). When it changes, every
   * `x-options-resolver` field in this form re-fetches its options.
   *
   * The health-check editor uses this to keep a COLLECTOR form's cross-form
   * pickers fresh: a collector resolver (e.g. tracestream's service / span-name
   * picker, or logstream's pattern / variable picker) reads the `streamId`
   * chosen in the sibling STRATEGY form, which lives outside the collector's
   * `value`. Passing a fingerprint of the strategy config here makes the picker
   * re-fetch when the operator switches the stream, instead of relying on the
   * form incidentally re-mounting. Keep it referentially stable (memoize the
   * serialization) so unrelated re-renders do not churn the pickers.
   */
  resolversDependencyKey?: string;
  /**
   * Optional list of available template properties for multi-type editor fields.
   * When provided, fields with x-editor-types get {{ autocomplete suggestions.
   */
  templateProperties?: TemplateProperty[];
  /**
   * Optional staged, context-aware completion provider for plain
   * single-line string fields. When supplied, default string inputs
   * render a {@link TemplateValueInput} wired to this provider instead
   * of a bare `Input`, so `{{ … }}` expressions get field / comparator /
   * value / filter autocomplete (the automation editor passes the
   * template-mode provider here). Omit it and string fields stay plain.
   */
  templateCompletionProvider?: TemplateCompletionProvider;
  /**
   * When `true`, the `templateCompletionProvider` is wired ONLY to plain
   * single-line string fields explicitly marked `x-templatable`; every other
   * string field stays a bare `Input`. Use this when only SOME fields accept
   * `{{ … }}` (e.g. the health-check editor, where a host is templatable but a
   * free-text label is not). Defaults to `false`, i.e. the provider applies to
   * every string field (the automation editor, where all config is templatable).
   */
  templatableFieldsOnly?: boolean;
  /**
   * Optional TypeScript declarations to inject into Monaco for `typescript`
   * or `javascript` editor-type fields. Typically built from a schema via
   * `generateTypeDefinitions()` so users get autocomplete + type errors
   * against the runtime context they'll see.
   */
  typeDefinitions?: string;
  /**
   * Optional list of environment-variable names that are available to
   * `shell` editor-type fields. When provided, Monaco autocompletes them
   * after `$` and `${`. Use this to surface platform-injected vars like
   * `EVENT_ID`, `PAYLOAD_*` etc. so users don't have to remember the names.
   */
  shellEnvVars?: ShellEnvVar[];
  /**
   * Optional initial content per editor language, used to populate empty
   * fields with a working example. Keyed by `EditorType`.
   */
  starterTemplates?: EditorStarterTemplates;
  /**
   * Optional renderer for the inline script-test panel. When supplied,
   * fields flagged `x-script-testable` (whose selected editor type is a
   * code language) render this beneath the editor so operators can run
   * the script against a sample context. Omit it and no test UI appears.
   */
  scriptTestRenderer?: ScriptTestRenderer;
  /**
   * Optional list of secret NAMES (never values) for `x-secret-env` record
   * fields. The owning page fetches these from the secrets plugin's
   * `listSecretNames` and passes them here so the secret-env editor offers
   * name autocomplete. Omit it and the editor still works as free text.
   */
  secretNames?: string[];
  /**
   * Optional lazy type-acquisition resolver forwarded to TS/JS editor-type
   * fields. When supplied, the editor fetches + registers the `.d.ts` of any
   * npm package the script imports, so `import { x } from "pkg"`
   * autocompletes. Injected by the owning page (see
   * `@checkstack/script-packages-frontend`).
   */
  acquireTypes?: AcquireTypes;
  /** Install identity (lockfile hash); resets acquired types on a new install. */
  acquireResetKey?: string;
  /**
   * The running release's `@checkstack/sdk` editor bundle, forwarded to TS/JS
   * editors so `import { defineHealthCheck } from "@checkstack/sdk/healthcheck"`
   * resolves with real, version-matched types.
   */
  sdkTypes?: ReadonlyArray<AcquiredTypeFile>;
  /** Release version; resets the mounted SDK libs on a deployment upgrade. */
  sdkTypesResetKey?: string;
  /**
   * Importable installed package names (already `@types/*`-free), forwarded to
   * TS/JS editors so the import specifier itself autocompletes
   * (`import {} from "lod"` -> `lodash`).
   */
  importablePackages?: string[];
  /**
   * Optional sample context for previewing `x-templatable` fields. When
   * supplied, a "Preview" line appears below each templatable string field
   * showing the rendered output against this context (e.g. a sample
   * environment's custom fields). Omit it and templatable fields render
   * normally with no preview.
   */
  templatePreviewContext?: TemplatePreviewContext;
  /**
   * Show the message of EVERY field that still needs something, touched or
   * not. Set it once a save was tried and failed. Before that the form only
   * shows a problem of a field the person has changed or left, so nothing is
   * red on a form that was just opened.
   */
  revealAllErrors?: boolean;
  /**
   * Optional externally-supplied per-field error messages, keyed by field
   * path (dot-joined for nested object fields, e.g. `spendCap.tokenBudget`).
   * Use this to surface SERVER validation failures inline on the offending
   * field. These render whenever present, independent of the touched-state
   * gate. Omit it (the default) and no external errors show.
   */
  fieldErrors?: FieldErrorMap;
  /**
   * The secrets whose value is already stored server-side (EDIT mode), as the
   * dotted paths a read returns (`password`, `auth.password`,
   * `webhooks.1.token`), describing the value the form was loaded with. A blank input on such a field means "keep the
   * existing secret" and is therefore VALID, not missing-required - the
   * redacted preview never returns the value, so the input is expected to be
   * empty. CREATE mode omits this (or passes `[]`) so blank required secrets
   * stay invalid. Drives both the validity boolean and the inline errors.
   */
  keepExistingSecretFields?: string[];
  /** Prefix of field DOM ids. Set it when a page shows several forms. */
  idPrefix?: string;
  /**
   * Render only one part of the form: `essential` (required fields without
   * a default) or `rest` (everything else, flat). A page that splits a form
   * renders it twice with the same value and `onChange`; validity
   * (`onValidChange`) always covers the WHOLE schema, so wire it on one.
   * Omit for the whole form.
   */
  part?: "essential" | "rest";
}

/** Props for the FormField component */
export interface FormFieldProps {
  id: string;
  /**
   * Render a nested object WITHOUT its own card and heading: the caller (an
   * array row) already frames it and names it.
   */
  bare?: boolean;
  /**
   * The property key of the field in its object (`retentionDays`). Lets the
   * renderer read the unit a plain time-keyed number is stored in.
   */
  fieldKey?: string;
  label: string;
  propSchema: JsonSchemaProperty;
  value: unknown;
  isRequired?: boolean;
  /** Says "Optional" after the label (see `isMarkedOptional`). */
  isOptional?: boolean;
  formValues: Record<string, unknown>;
  /**
   * Replace several top-level fields of the form at once (forwarded to a
   * contributed renderer as `onFormChange`). Absent when the form cannot.
   */
  onFormChange?: (args: { patch: Readonly<Record<string, unknown>> }) => void;
  /** Forwarded to a contributed renderer as `reportIssues`. Absent when the form cannot take reports. */
  onReportIssues?: (issues: readonly FieldIssue[]) => void;
  optionsResolvers?: Record<string, OptionsResolver>;
  /**
   * Fingerprint of external (non-form) state resolvers depend on; forwarded to
   * `DynamicOptionsField` so a cross-form picker re-fetches when it changes.
   * See {@link DynamicFormProps.resolversDependencyKey}.
   */
  resolversDependencyKey?: string;
  templateProperties?: TemplateProperty[];
  templateCompletionProvider?: TemplateCompletionProvider;
  /**
   * When `true`, only fields marked `x-templatable` get the
   * `templateCompletionProvider` wired in; other string fields stay plain.
   * See {@link DynamicFormProps.templatableFieldsOnly}.
   */
  templatableFieldsOnly?: boolean;
  typeDefinitions?: string;
  shellEnvVars?: ShellEnvVar[];
  starterTemplates?: EditorStarterTemplates;
  scriptTestRenderer?: ScriptTestRenderer;
  secretNames?: string[];
  acquireTypes?: AcquireTypes;
  acquireResetKey?: string;
  sdkTypes?: ReadonlyArray<AcquiredTypeFile>;
  sdkTypesResetKey?: string;
  importablePackages?: string[];
  /** Sample context for previewing `x-templatable` fields. */
  templatePreviewContext?: TemplatePreviewContext;
  /**
   * Current value of the sibling `x-secret-env` mapping field within the
   * SAME config object as this field, located by annotation. Threaded down
   * so a testable script field can forward it to {@link ScriptTestRenderer}.
   */
  siblingSecretEnv?: Record<string, string>;
  /**
   * The messages the form shows right now, by path (`steps.2.url`). Each
   * field draws the one of its own `path` under itself. A contributed
   * renderer receives the entries under this field as `issues` with paths
   * relative to the field.
   */
  fieldErrors?: Readonly<Record<string, string>>;
  /** Dotted path of this field from the form root (`auth.password`, `hooks.0.token`). */
  path: string;
  /**
   * EDIT mode: the paths of the secrets that have a value stored server-side
   * (their redacted preview arrives blank). A secret input at one of them says
   * so, and offers "Clear" when it is optional, which emits
   * {@link SECRET_CLEAR_SENTINEL} so the backend removes the stored value.
   */
  storedSecretPaths?: ReadonlySet<string>;
  /** Callback when value changes. Omit val to clear the field. */
  onChange: (val?: unknown) => void;
}


/** Props for the DynamicOptionsField component */
export interface DynamicOptionsFieldProps {
  id: string;
  /** Names the control; the label itself is drawn by the row around it. */
  label: string;
  /** Shown in the catalog dialog. */
  description?: string;
  value: unknown;
  isRequired?: boolean;
  /** The field shows a problem, and the id of its message. */
  invalid?: boolean;
  errorId?: string;
  resolverName: string;
  dependsOn?: string[];
  searchable?: boolean;
  /** Render style: compact `select` (default) or a browsable `catalog` modal. */
  optionsStyle?: "select" | "catalog";
  /**
   * The field's JSON-schema value type. Resolver options always carry STRING
   * values (`ResolverOption.value`), so a `number`/`integer` field must coerce
   * the picked option back to a number before emitting it (or the backend zod
   * schema rejects the saved string) and stringify its stored value for option
   * matching (or a stored `0` never shows as selected). Omitted/`"string"`
   * keeps the historical pass-through behavior.
   */
  valueType?: "string" | "number" | "integer";
  formValues: Record<string, unknown>;
  optionsResolvers: Record<string, OptionsResolver>;
  /**
   * Fingerprint of external (non-form) state this field's resolver depends on.
   * Included in the fetch effect's dependencies alongside the field's own
   * `x-depends-on` values, so the options re-fetch when the external state
   * changes even though it is not part of `formValues`. See
   * {@link DynamicFormProps.resolversDependencyKey}.
   */
  resolversDependencyKey?: string;
  /**
   * The field also takes values that are not in the list (an id typed by hand,
   * a template). Such a value stays when a field it depends on changes.
   */
  allowsUnlisted?: boolean;
  /** Callback when value changes. Omit val to clear the field. */
  onChange: (val?: unknown) => void;
  /** Called after each options fetch with the result (or the failure). */
  onOptionsLoaded?: (result: { options: ResolverOption[]; failure?: OptionsFailure }) => void;
}

/** Options that could not be loaded, and how to ask again. */
export interface OptionsFailure {
  error: unknown;
  retry: () => void;
}

/** Props for the JsonField component */
export interface JsonFieldProps {
  id: string;
  /** The field's label; names the entries in a problem ("Header 2"). */
  label: string;
  /** A string is text that is not JSON (yet). */
  value: Record<string, unknown> | string | undefined;
  propSchema: JsonSchemaProperty;
  /** The problem the form already shows for this field, so it is not said twice. */
  shownError?: string;
  /** Stored secrets below this field, relative to it: leaving them out is no problem. */
  storedSecretPaths?: readonly string[];
  /** Receives the parsed value, only while it is valid. */
  onChange: (val: Record<string, unknown>) => void;
  /**
   * Receives what was typed while it is not valid: the text itself, or JSON of
   * the wrong shape. A form holds it as the field's value and counts it as a
   * problem, so a save says what is wrong instead of quietly storing the value
   * from before the edit.
   */
  onInvalid?: (typed: unknown) => void;
}
