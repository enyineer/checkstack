import React, { useEffect, useState } from "react";
import type { FieldIssue } from "@checkstack/frontend-api";
import { Braces, Eye, EyeOff, Plus, Trash} from "lucide-react";
import { renderTemplatePreview } from "@checkstack/template-engine";
import {
  SECRET_CLEAR_SENTINEL,
  fieldKindOf,
  isSecretClearSentinel,
  isStoredSecretMarker,
  type DurationStorageUnit,
} from "@checkstack/common";

import {
  Input,
  SuggestInput,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Button,
  Textarea,
  Toggle,
  ColorPicker,
  TemplateValueInput,
  DurationInput,
  type DurationValue,
  ConfirmationModal,
  LabelWithHelp,
  parseFieldHelp,
  SegmentedControl,
  type FieldHelpContent,
} from "../../index";

import type { FormFieldProps, JsonSchemaProperty } from "./types";
import {
  fieldLabel,
  isFieldRequired,
  getCleanDescription,
  NONE_SENTINEL,
  findSecretEnvSibling,
  nestedChildrenRequired,
  coerceNumberInput,
  isArrayItemNonTrivial,
  scopeArrayItemFormValues,
  singularizeLabel,
  selectPlaceholder,
} from "./utils";
import { DynamicOptionsField } from "./DynamicOptionsField";
import { PickOrTemplateField } from "./PickOrTemplateField";
import { JsonField } from "./JsonField";
import { StructuredField } from "./StructuredField";
import { MultiTypeEditorField } from "./MultiTypeEditorField";
import { SecretEnvEditor } from "./SecretEnvEditor";
import { KeyValueEditor } from "./KeyValueEditor";
import {
  FieldFallbackNotice,
  FieldRendererBoundary,
  useFieldRenderer,
} from "./ContributedField";
import { useFormHost } from "./FormHost";
import { issuesForField } from "./formLayout.logic";
import {
  enumOptionLabel,
  fieldPlaceholder,
  recordToPairs,
  pairsToRecord,
  secretReferenceName,
  secretReference,
  inferredDuration,
  numberRangeHint,
  suggestionKind,
  suggestionValues,
} from "./fieldHints.logic";

/**
 * Recursive field renderer that handles all supported JSON Schema types.
 */
export const FormField: React.FC<FormFieldProps> = ({
  id,
  bare = false,
  fieldKey,
  label,
  propSchema,
  value,
  isRequired,
  formValues,
  onFormChange,
  onReportIssues,
  optionsResolvers,
  resolversDependencyKey,
  templateProperties,
  templateCompletionProvider,
  templatableFieldsOnly,
  typeDefinitions,
  shellEnvVars,
  starterTemplates,
  scriptTestRenderer,
  secretNames,
  acquireTypes,
  acquireResetKey,
  sdkTypes,
  sdkTypesResetKey,
  importablePackages,
  templatePreviewContext,
  siblingSecretEnv,
  path,
  storedSecretPaths,
  invalid,
  errorId,
  fieldErrors,
  onBlur,
  onChange,
}) => {
  const description = propSchema.description || "";
  const storedSecret = storedSecretPaths?.has(path) ?? false;
  const clearableSecret = storedSecret && !isRequired;
  const host = useFormHost();
  // `reportIssues` keeps one identity for the field's lifetime, so a renderer
  // may list it in an effect's dependencies without re-reporting every render.
  const reportRef = React.useRef(onReportIssues);
  reportRef.current = onReportIssues;
  const stableReport = React.useCallback(
    (issues: readonly FieldIssue[]) => reportRef.current?.(issues),
    [],
  );
  const kind = fieldKindOf(propSchema as Record<string, unknown>);
  const ContributedRenderer = useFieldRenderer(kind);
  // Optional rich help (`x-help`) shown behind an "i" button next to the label.
  const fieldHelp = parseFieldHelp(propSchema["x-help"]);
  const describedBy = invalid && errorId ? errorId : undefined;

  // Const field handling - must be before any early returns (rules-of-hooks)
  const isConstField = propSchema.const !== undefined;
  useEffect(() => {
    if (isConstField && value !== propSchema.const) {
      onChange(propSchema.const);
    }
  }, [isConstField, value, propSchema.const, onChange]);

  // A renderer a plugin contributed for this field's kind (custom kinds, the
  // resource picker, or an override of a built-in kind) draws the control;
  // the form keeps the label, help and error layout.
  if (ContributedRenderer && !isConstField) {
    const cleanDesc = getCleanDescription(description);
    const fallback = (
      <Input
        id={id}
        value={typeof value === "string" ? value : ""}
        onChange={(e) => onChange(e.target.value === "" ? undefined : e.target.value)}
      />
    );
    return (
      <div className="space-y-2">
        <div>
          <LabelWithHelp htmlFor={id} required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
          {cleanDesc && (
            <p className="text-sm text-muted-foreground mt-0.5">{cleanDesc}</p>
          )}
        </div>
        <FieldRendererBoundary fallback={fallback}>
          <ContributedRenderer
            id={id}
            label={label}
            description={cleanDesc || undefined}
            value={value}
            onChange={(next) => onChange(next)}
            {...(onFormChange ? { onFormChange } : {})}
            {...(onReportIssues ? { reportIssues: stableReport } : {})}
            {...(templateCompletionProvider ? { completionProvider: templateCompletionProvider } : {})}
            required={isRequired ?? false}
            invalid={invalid ?? false}
            issues={issuesForField({ key: fieldKey ?? "", errors: fieldErrors })}
            errorId={errorId}
            schema={propSchema as Record<string, unknown>}
            options={propSchema["x-field-options"] ?? {}}
            formValues={formValues}
            hostValues={host.hostValues ?? {}}
            secretNames={secretNames ?? host.secretNames ?? []}
            templating={
              templateCompletionProvider &&
              (!templatableFieldsOnly || propSchema["x-templatable"] === true)
                ? {
                    renderTemplateInput: ({ value: text, onChange: setText }) => (
                      <TemplateValueInput
                        id={`${id}-template`}
                        value={text}
                        onChange={setText}
                        placeholder="{{ trigger.payload.… }} or an id"
                        completionProvider={templateCompletionProvider}
                      />
                    ),
                  }
                : undefined
            }
          />
        </FieldRendererBoundary>
      </div>
    );
  }

  // A resource field or a plugin kind whose renderer is not loaded (yet):
  // keep the form usable with the kind's plain input and say why.
  if (
    !isConstField &&
    (propSchema["x-resource"] !== undefined || propSchema["x-field-kind"] !== undefined)
  ) {
    const cleanDesc = getCleanDescription(description);
    const multiple = propSchema["x-resource"]?.multiple === true;
    return (
      <div className="space-y-2">
        <div>
          <LabelWithHelp htmlFor={id} required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
          {cleanDesc && (
            <p className="text-sm text-muted-foreground mt-0.5">{cleanDesc}</p>
          )}
        </div>
        {propSchema["x-resource"] === undefined && propSchema.type !== "string" ? (
          <StructuredField
            id={id}
            value={value}
            propSchema={propSchema}
            onChange={(val) => onChange(val)}
            invalid={invalid}
            errorId={errorId}
            issues={issuesForField({ key: fieldKey ?? "", errors: fieldErrors })}
          />
        ) : (
          <Input
            id={id}
            value={
              multiple
                ? (Array.isArray(value) ? value.join(", ") : "")
                : typeof value === "string"
                  ? value
                  : ""
            }
            onChange={(e) => {
              const raw = e.target.value;
              if (multiple) {
                const ids = raw.split(",").map((part) => part.trim()).filter(Boolean);
                onChange(ids.length === 0 ? undefined : ids);
              } else {
                onChange(raw === "" ? undefined : raw);
              }
            }}
            onBlur={onBlur}
            invalid={invalid}
            aria-describedby={describedBy}
            placeholder={multiple ? "Ids, separated by commas" : "Id"}
          />
        )}
        <FieldFallbackNotice>
          {propSchema["x-resource"]
            ? "The picker is not available here; enter the id."
            : "This field's editor is not available here; edit the value as text."}
        </FieldFallbackNotice>
      </div>
    );
  }

  // Dynamic options via resolver
  const resolverName = propSchema["x-options-resolver"];
  if (resolverName && optionsResolvers) {
    // In a templating form (the automation editor) a picked id can also be a
    // template - offer pick-or-template, under the same rule string fields use
    // for template autocomplete.
    const templatable =
      Boolean(templateCompletionProvider) &&
      (!templatableFieldsOnly || propSchema["x-templatable"] === true) &&
      propSchema.type !== "number" &&
      propSchema.type !== "integer";
    if (templatable && templateCompletionProvider) {
      return (
        <PickOrTemplateField
          id={id}
          label={label}
          description={description}
          help={fieldHelp}
          value={value}
          isRequired={isRequired}
          resolverName={resolverName}
          dependsOn={propSchema["x-depends-on"]}
          searchable={propSchema["x-searchable"] === true}
          optionsStyle={propSchema["x-options-style"]}
          formValues={formValues}
          optionsResolvers={optionsResolvers}
          resolversDependencyKey={resolversDependencyKey}
          onChange={onChange}
          templateCompletionProvider={templateCompletionProvider}
        />
      );
    }
    return (
      <DynamicOptionsField
        id={id}
        label={label}
        description={description}
        help={fieldHelp}
        value={value}
        isRequired={isRequired}
        resolverName={resolverName}
        dependsOn={propSchema["x-depends-on"]}
        searchable={propSchema["x-searchable"] === true}
        optionsStyle={propSchema["x-options-style"]}
        valueType={
          propSchema.type === "number" || propSchema.type === "integer"
            ? propSchema.type
            : undefined
        }
        formValues={formValues}
        optionsResolvers={optionsResolvers}
        resolversDependencyKey={resolversDependencyKey}
        onChange={onChange}
      />
    );
  }

  if (isConstField) {
    return <></>;
  }

  // Duration field — render the DurationInput (single-unit duration
  // object). Marked via `x-duration: true` or `format: "duration"`. This
  // branch is intentionally additive and sits before the generic union /
  // object handlers so a `for:` / threshold-window config renders the
  // widget rather than the raw oneOf discriminator picker.
  const durationHint = propSchema["x-duration"];
  const isDuration =
    (durationHint !== undefined && durationHint !== false) ||
    propSchema.format === "duration";
  if (isDuration) {
    const cleanDesc = getCleanDescription(description);
    const hint = typeof durationHint === "object" ? durationHint : undefined;
    return (
      <div className="space-y-2">
        <div>
          <LabelWithHelp htmlFor={id} required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
          {cleanDesc && (
            <p className="text-sm text-muted-foreground mt-0.5">{cleanDesc}</p>
          )}
        </div>
        {hint && hint.storedAs !== "object" ? (
          <DurationInput
            id={id}
            storedAs={hint.storedAs as DurationStorageUnit}
            presets={hint.presets}
            min={hint.min}
            max={hint.max}
            value={typeof value === "number" ? value : undefined}
            onChange={(next: number | undefined) => onChange(next)}
            invalid={invalid}
            aria-describedby={describedBy}
            onBlur={onBlur}
          />
        ) : (
          <DurationInput
            id={id}
            presets={hint?.presets}
            min={hint?.min}
            max={hint?.max}
            value={value as DurationValue | undefined}
            onChange={(next) => onChange(next)}
            invalid={invalid}
            aria-describedby={describedBy}
            onBlur={onBlur}
          />
        )}
      </div>
    );
  }

  // Enum handling
  if (propSchema.enum) {
    const cleanDesc = getCleanDescription(description);
    const enumValues = propSchema.enum;
    const labels = propSchema["x-enum-labels"];
    const style = propSchema["x-enum-style"] ?? "select";
    const current =
      (value as string) || (propSchema.default as string | undefined) || "";
    if (style === "segmented" && enumValues.length <= 5) {
      return (
        <div className="space-y-2">
          <div>
            <LabelWithHelp htmlFor={id} required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
            {cleanDesc && (
              <p className="text-sm text-muted-foreground mt-0.5">{cleanDesc}</p>
            )}
          </div>
          <SegmentedControl
            ariaLabel={label}
            value={current}
            onValueChange={(next) => onChange(next)}
            options={enumValues.map((opt) => ({
              value: opt,
              label: enumOptionLabel({ value: opt, labels }),
              title: labels?.[opt]?.description,
            }))}
          />
        </div>
      );
    }
    if (style === "cards") {
      return (
        <fieldset className="space-y-2">
          <legend className="contents">
            <LabelWithHelp required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
          </legend>
          {cleanDesc && (
            <p className="text-sm text-muted-foreground mt-0.5">{cleanDesc}</p>
          )}
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={label}>
            {enumValues.map((opt) => {
              const selected = current === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChange(opt)}
                  className={`rounded-md border bg-card p-3 text-left text-sm ${selected ? "border-primary" : "border-border hover:bg-hover"}`}
                >
                  <span className="font-medium">{enumOptionLabel({ value: opt, labels })}</span>
                  {labels?.[opt]?.description && (
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {labels[opt].description}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </fieldset>
      );
    }
    return (
      <div className="space-y-2">
        <div>
          <LabelWithHelp htmlFor={id} required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
          {cleanDesc && (
            <p className="text-sm text-muted-foreground mt-0.5">{cleanDesc}</p>
          )}
        </div>
        <div className="relative">
          <Select
            value={(value as string) || (propSchema.default as string) || ""}
            onValueChange={(val) =>
              onChange(val === NONE_SENTINEL ? undefined : val)
            }
          >
            <SelectTrigger id={id}>
              <SelectValue placeholder={selectPlaceholder(label)} />
            </SelectTrigger>
            <SelectContent>
              {!isRequired && (
                <SelectItem
                  value={NONE_SENTINEL}
                  className="text-muted-foreground"
                >
                  None
                </SelectItem>
              )}
              {enumValues.map((opt: string) => (
                <SelectItem key={opt} value={opt}>
                  {enumOptionLabel({ value: opt, labels })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    );
  }

  // String
  if (propSchema.type === "string") {
    const cleanDesc = getCleanDescription(description);

    // Multi-type editor field (x-editor-types)
    const editorTypes = propSchema["x-editor-types"];
    if (editorTypes && editorTypes.length > 0) {
      return (
        <div className="space-y-2">
          <MultiTypeEditorField
            id={id}
            label={label}
            description={cleanDesc}
            help={fieldHelp}
            value={value as string | undefined}
            isRequired={isRequired}
            editorTypes={editorTypes}
            templateProperties={templateProperties}
            typeDefinitions={typeDefinitions}
            shellEnvVars={shellEnvVars}
            starterTemplates={starterTemplates}
            scriptTestRenderer={
              propSchema["x-script-testable"] === true
                ? scriptTestRenderer
                : undefined
            }
            acquireTypes={acquireTypes}
            acquireResetKey={acquireResetKey}
            sdkTypes={sdkTypes}
            sdkTypesResetKey={sdkTypesResetKey}
            importablePackages={importablePackages}
            fieldId={id}
            siblingSecretEnv={siblingSecretEnv}
            onChange={onChange as (val: string | undefined) => void}
          />
          {propSchema["x-templatable"] && templatePreviewContext && (
            <TemplatePreviewLine
              value={(value as string) || ""}
              context={templatePreviewContext}
            />
          )}
        </div>
      );
    }

    const isTextarea =
      propSchema.format === "textarea" ||
      propSchema["x-multiline"] === true ||
      propSchema.description?.includes("[textarea]");
    const isSecret = (
      propSchema as JsonSchemaProperty & { "x-secret"?: boolean }
    )["x-secret"];

    // Secret textarea fields (e.g., PEM certificates)
    if (isTextarea && isSecret) {
      return (
        <SecretTextareaField
          id={id}
          label={label}
          description={cleanDesc}
          help={fieldHelp}
          value={value as string}
          isRequired={isRequired}
          storedSecret={storedSecret}
          clearableSecret={clearableSecret}
          onChange={onChange}
        />
      );
    }

    // Textarea fields
    if (isTextarea) {
      return (
        <div className="space-y-2">
          <div>
            <LabelWithHelp htmlFor={id} required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
            {cleanDesc && (
              <p className="text-sm text-muted-foreground mt-0.5">
                {cleanDesc}
              </p>
            )}
          </div>
          <Textarea
            id={id}
            value={(value as string) || ""}
            onChange={(e) => onChange(e.target.value)}
            placeholder={fieldPlaceholder({ propSchema })}
            onBlur={onBlur}
            rows={5}
          />
        </div>
      );
    }

    // Secret field (password input)
    if (isSecret) {
      return (
        <SecretField
          id={id}
          label={label}
          description={cleanDesc}
          help={fieldHelp}
          value={value as string}
          isRequired={isRequired}
          storedSecret={storedSecret}
          clearableSecret={clearableSecret}
          allowReference={propSchema["x-secret-reference"] === true}
          secretNames={secretNames ?? host.secretNames}
          onChange={onChange}
        />
      );
    }

    // Color picker field
    const isColor = (
      propSchema as JsonSchemaProperty & { "x-color"?: boolean }
    )["x-color"];

    if (isColor) {
      return (
        <div className="space-y-2">
          <div>
            <LabelWithHelp htmlFor={id} required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
            {cleanDesc && (
              <p className="text-sm text-muted-foreground mt-0.5">
                {cleanDesc}
              </p>
            )}
          </div>
          <ColorPicker
            id={id}
            value={(value as string) || ""}
            onChange={(val) => onChange(val)}
            placeholder={
              propSchema.default
                ? String(propSchema.default)
                : // eslint-disable-next-line checkstack/porcelain-visual-rules -- placeholder text of a colour input, not styling
                  "#000000"
            }
          />
        </div>
      );
    }

    // Default string input. When a completion provider is supplied the field
    // gets a TemplateValueInput wired to it for `{{ … }}` autocomplete; without
    // one, keep the bare Input so other DynamicForm consumers are unaffected.
    // `templatableFieldsOnly` restricts the provider to fields explicitly
    // marked `x-templatable` (the health-check editor, where only some fields
    // template); the default (false) applies it to every string field (the
    // automation editor, where all config is templatable).
    const isTemplatable = propSchema["x-templatable"] === true;
    const useTemplateInput =
      Boolean(templateCompletionProvider) &&
      (!templatableFieldsOnly || isTemplatable);
    const placeholder = fieldPlaceholder({ propSchema });
    const suggestionOf = suggestionKind({ fieldKey, propSchema });
    const suggestions = suggestionOf
      ? suggestionValues({ kind: suggestionOf })
      : undefined;
    return (
      <div className="space-y-2">
        <div>
          <div className="flex items-center gap-2">
            <LabelWithHelp htmlFor={id} required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
            {isTemplatable && <TemplatableBadge />}
          </div>
          {cleanDesc && (
            <p className="text-sm text-muted-foreground mt-0.5">{cleanDesc}</p>
          )}
        </div>
        {useTemplateInput && templateCompletionProvider ? (
          <TemplateValueInput
            id={id}
            value={(value as string) || ""}
            onChange={(next) => onChange(next)}
            placeholder={placeholder}
            completionProvider={templateCompletionProvider}
          />
        ) : (
          suggestions ? (
            <SuggestInput
              id={id}
              value={(value as string) || ""}
              onChange={onChange}
              onBlur={onBlur}
              placeholder={placeholder}
              invalid={invalid}
              aria-describedby={describedBy}
              suggestions={suggestions}
            />
          ) : (
            <Input
              id={id}
              value={(value as string) || ""}
              onChange={(e) => onChange(e.target.value)}
              onBlur={onBlur}
              placeholder={placeholder}
              invalid={invalid}
              aria-describedby={describedBy}
            />
          )
        )}
        {isTemplatable && templatePreviewContext && (
          <TemplatePreviewLine
            value={(value as string) || ""}
            context={templatePreviewContext}
          />
        )}
      </div>
    );
  }

  // A plain number whose key names its time unit (`timeoutMs`,
  // `retentionDays`) is a time span: edit it as one, stored as before.
  const inferredSpan = inferredDuration({ key: fieldKey, propSchema });
  if (inferredSpan) {
    const cleanDesc = getCleanDescription(description);
    const fallback = typeof propSchema.default === "number" ? propSchema.default : undefined;
    return (
      <div className="space-y-2">
        <div>
          <LabelWithHelp htmlFor={id} required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
          {cleanDesc && (
            <p className="text-sm text-muted-foreground mt-0.5">{cleanDesc}</p>
          )}
        </div>
        <DurationInput
          id={id}
          storedAs={inferredSpan.storedAs}
          min={inferredSpan.min}
          max={inferredSpan.max}
          value={typeof value === "number" ? value : fallback}
          onChange={(next: number | undefined) =>
            onChange(
              next !== undefined && propSchema.type === "integer" ? Math.round(next) : next,
            )
          }
          invalid={invalid}
          aria-describedby={describedBy}
          onBlur={onBlur}
        />
      </div>
    );
  }

  // Number. The bounds are the schema's: they show as a hint and are
  // reported inline by the form's validation, never by the browser.
  if (propSchema.type === "number" || propSchema.type === "integer") {
    const cleanDesc = getCleanDescription(description);
    const rangeHint = numberRangeHint({ propSchema });
    return (
      <div className="space-y-2">
        <div>
          <LabelWithHelp htmlFor={id} required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
          {cleanDesc && (
            <p className="text-sm text-muted-foreground mt-0.5">{cleanDesc}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Input
            id={id}
            type="number"
            value={
              value === undefined
                ? (propSchema.default as number | string) || ""
                : (value as number | string)
            }
            onChange={(e) =>
              onChange(
                coerceNumberInput({
                  raw: e.target.value,
                  isInteger: propSchema.type === "integer",
                }),
              )
            }
            onBlur={onBlur}
            placeholder={propSchema["x-placeholder"]}
            invalid={invalid}
            aria-describedby={describedBy}
            className={propSchema["x-unit"] ? "w-40" : undefined}
          />
          {propSchema["x-unit"] && (
            <span className="text-sm text-muted-foreground">{propSchema["x-unit"]}</span>
          )}
        </div>
        {rangeHint && <p className="text-xs text-muted-foreground">{rangeHint}</p>}
      </div>
    );
  }

  // Boolean
  if (propSchema.type === "boolean") {
    const cleanDesc = getCleanDescription(description);
    return (
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <LabelWithHelp htmlFor={id} className="cursor-pointer" required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
          {cleanDesc && (
            <p className="text-sm text-muted-foreground mt-0.5">{cleanDesc}</p>
          )}
        </div>
        <Toggle
          id={id}
          checked={
            value === undefined
              ? (propSchema.default as boolean) || false
              : (value as boolean)
          }
          onCheckedChange={(checked) => onChange(checked)}
        />
      </div>
    );
  }

  // Key-value record (headers, labels) declared with `field.keyValue`.
  if (propSchema.type === "object" && propSchema["x-key-value"]) {
    const cleanDesc = getCleanDescription(description);
    const labels = propSchema["x-key-value"];
    return (
      <div className="space-y-2">
        <div>
          <LabelWithHelp htmlFor={id} required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
          {cleanDesc && (
            <p className="text-sm text-muted-foreground mt-0.5">{cleanDesc}</p>
          )}
        </div>
        <KeyValueEditor
          id={id}
          value={recordToPairs(value)}
          onChange={(pairs) => onChange(pairsToRecord(pairs))}
          keyPlaceholder={labels.keyLabel ?? "Key"}
          valuePlaceholder={labels.valueLabel ?? "Value"}
          keyLabel={labels.keyLabel ?? "Key"}
          valueLabel={labels.valueLabel ?? "Value"}
        />
      </div>
    );
  }

  // Dictionary/Record (headers)
  // Secret -> env mapping: a dedicated editor (env name + secret-name
  // picker) instead of the raw JSON record fallback.
  if (
    propSchema.type === "object" &&
    propSchema.additionalProperties &&
    propSchema["x-secret-env"]
  ) {
    const cleanDesc = getCleanDescription(description);
    return (
      <div className="space-y-2">
        <div>
          <LabelWithHelp htmlFor={id} required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
          {cleanDesc && (
            <p className="text-sm text-muted-foreground mt-0.5">{cleanDesc}</p>
          )}
        </div>
        <SecretEnvEditor
          id={id}
          value={(value as Record<string, string> | undefined) ?? {}}
          secretNames={secretNames}
          onChange={(next) => onChange(next)}
        />
      </div>
    );
  }

  // A record of secrets (header values, tokens per name): one masked input per
  // entry. A JSON editor would show every typed secret in the clear.
  if (
    propSchema.type === "object" &&
    typeof propSchema.additionalProperties === "object" &&
    propSchema.additionalProperties["x-secret"] === true
  ) {
    return (
      <SecretRecordField
        id={id}
        label={label}
        description={getCleanDescription(description)}
        help={fieldHelp}
        isRequired={isRequired}
        value={(value as Record<string, unknown> | undefined) ?? {}}
        path={path}
        storedSecretPaths={storedSecretPaths}
        onChange={onChange}
      />
    );
  }

  if (propSchema.type === "object" && propSchema.additionalProperties) {
    const storedBelow = [...(storedSecretPaths ?? [])]
      .filter((stored) => stored.startsWith(`${path}.`))
      .map((stored) => stored.slice(path.length + 1));
    const cleanDesc = getCleanDescription(description);
    return (
      <div className="space-y-2">
        <div>
          <LabelWithHelp htmlFor={id} required={isRequired} help={fieldHelp} subject={label}>{label} (JSON)</LabelWithHelp>
          {cleanDesc && (
            <p className="text-sm text-muted-foreground mt-0.5">{cleanDesc}</p>
          )}
        </div>
        <JsonField
          id={id}
          value={value as Record<string, unknown>}
          propSchema={propSchema}
          onChange={(val) => onChange(val)}
        />
        {storedBelow.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Stored and hidden: {storedBelow.join(", ")}. Leave them out to keep
            them.
          </p>
        )}
      </div>
    );
  }

  // Object (Nested Form)
  if (propSchema.type === "object" && propSchema.properties) {
    // Resolve the secret→env sibling within THIS object so a nested
    // testable script field forwards the right mapping to the test panel.
    const nestedSecretEnv = findSecretEnvSibling({
      properties: propSchema.properties,
      values: value as Record<string, unknown> | undefined,
    });
    // An OPTIONAL nested object (e.g. an opt-in spend cap) only marks its
    // schema-required children with `*` once the operator starts providing the
    // object; while empty, supplying it is optional. A required object always
    // marks them. (See nestedChildrenRequired.)
    const childrenRequired = nestedChildrenRequired({
      objectRequired: isRequired ?? false,
      objectValue: value,
    });
    return (
      <div className={bare ? "space-y-4" : "space-y-4 p-4 border rounded-lg bg-muted/30"}>
        {!bare && <p className="text-sm font-semibold">{label}</p>}
        {Object.entries(propSchema.properties).map(([key, subSchema]) => (
          <FormField
            key={key}
            id={`${id}.${key}`}
            fieldKey={key}
            label={fieldLabel({ key, propSchema: subSchema })}
            propSchema={subSchema}
            value={(value as Record<string, unknown>)?.[key]}
            isRequired={childrenRequired && isFieldRequired({ key, required: propSchema.required, propSchema: subSchema })}
            formValues={formValues}
            optionsResolvers={optionsResolvers}
            resolversDependencyKey={resolversDependencyKey}
            templateProperties={templateProperties}
            templateCompletionProvider={templateCompletionProvider}
            templatableFieldsOnly={templatableFieldsOnly}
            typeDefinitions={typeDefinitions}
            shellEnvVars={shellEnvVars}
            starterTemplates={starterTemplates}
            scriptTestRenderer={scriptTestRenderer}
            secretNames={secretNames}
            acquireTypes={acquireTypes}
            acquireResetKey={acquireResetKey}
            sdkTypes={sdkTypes}
            sdkTypesResetKey={sdkTypesResetKey}
            importablePackages={importablePackages}
            templatePreviewContext={templatePreviewContext}
            siblingSecretEnv={nestedSecretEnv}
            path={`${path}.${key}`}
            storedSecretPaths={storedSecretPaths}
            onChange={(val) =>
              onChange({ ...(value as Record<string, unknown>), [key]: val })
            }
          />
        ))}
      </div>
    );
  }

  // Array support
  if (propSchema.type === "array") {
    const items = (value as unknown[]) || [];
    const itemSchema = propSchema.items;
    const cleanDesc = getCleanDescription(description);

    if (!itemSchema) return <></>;

    // Rows are named by the singular noun ("Namespace 1"), never the plural
    // field label plus a hash ("Namespaces #1"); the add button says what it
    // adds ("Add namespace").
    const itemNoun = itemSchema.title?.trim() || singularizeLabel(label);
    const addLabel = `Add ${itemNoun.charAt(0).toLowerCase()}${itemNoun.slice(1)}`;

    // Helper to create initial value for new array items
    const createNewItem = (): unknown => {
      // Handle primitive types
      if (itemSchema.type === "string") {
        return itemSchema.default ?? "";
      }
      if (itemSchema.type === "number" || itemSchema.type === "integer") {
        return itemSchema.default ?? 0;
      }
      if (itemSchema.type === "boolean") {
        return itemSchema.default ?? false;
      }

      // Check if itemSchema is a discriminated union
      const variants = itemSchema.oneOf || itemSchema.anyOf;
      if (variants && variants.length > 0) {
        const firstVariant = variants[0];
        if (firstVariant.properties) {
          const newItem: Record<string, unknown> = {};
          // Find discriminator and set all properties with defaults
          for (const [propKey, propDef] of Object.entries(
            firstVariant.properties,
          )) {
            if (propDef.const !== undefined) {
              // This is the discriminator field
              newItem[propKey] = propDef.const;
            } else if (propDef.default !== undefined) {
              newItem[propKey] = propDef.default;
            }
          }
          return newItem;
        }
      }
      // Fallback to empty object for regular object items
      return {};
    };

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <LabelWithHelp required={isRequired} help={fieldHelp} subject={label}>{label}</LabelWithHelp>
            {cleanDesc && (
              <p className="text-sm text-muted-foreground mt-0.5">
                {cleanDesc}
              </p>
            )}
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onChange([...items, createNewItem()])}
            className="h-8 gap-1 transition-all hover:bg-accent hover:text-accent-foreground"
          >
            <Plus className="h-4 w-4" />
            {addLabel}
          </Button>
        </div>
        {items.length === 0 && (
          <p className="text-xs text-muted-foreground italic">
            No items added yet.
          </p>
        )}
        <div className="space-y-4">
          {items.map((item: unknown, index: number) => {
            // Row-scope the form values so a resolver inside this item can read
            // its OWN row's siblings (e.g. a `{key,value}` filter row's value
            // dropdown depending on that row's `key`) alongside the whole-form
            // values. The object branch forwards this unchanged to child fields.
            const itemFormValues = scopeArrayItemFormValues({ formValues, item });
            return (
            <ArrayItemRow
              key={index}
              item={item}
              isObject={itemSchema.type === "object"}
              label={`${itemNoun} ${index + 1}`}
              onRemove={() => {
                const next = [...(items as unknown[])];
                next.splice(index, 1);
                onChange(next);
              }}
            >
              <FormField
                id={`${id}[${index}]`}
                bare
                label={`${itemNoun} ${index + 1}`}
                propSchema={itemSchema}
                value={item}
                formValues={itemFormValues}
                optionsResolvers={optionsResolvers}
                resolversDependencyKey={resolversDependencyKey}
                templateProperties={templateProperties}
                templateCompletionProvider={templateCompletionProvider}
                templatableFieldsOnly={templatableFieldsOnly}
                typeDefinitions={typeDefinitions}
                shellEnvVars={shellEnvVars}
                starterTemplates={starterTemplates}
                scriptTestRenderer={scriptTestRenderer}
                secretNames={secretNames}
                acquireTypes={acquireTypes}
                acquireResetKey={acquireResetKey}
                sdkTypes={sdkTypes}
                sdkTypesResetKey={sdkTypesResetKey}
                importablePackages={importablePackages}
                templatePreviewContext={templatePreviewContext}
                path={`${path}.${index}`}
                storedSecretPaths={storedSecretPaths}
                onChange={(val) => {
                  const next = [...(items as unknown[])];
                  next[index] = val;
                  onChange(next);
                }}
              />
            </ArrayItemRow>
            );
          })}
        </div>
      </div>
    );
  }

  // Discriminated Union (oneOf/anyOf) with object variants
  const unionVariants = propSchema.oneOf || propSchema.anyOf;
  if (unionVariants && unionVariants.length > 0) {
    // Find the discriminator field by looking for a property with "const" in each variant
    const firstVariant = unionVariants[0];
    if (!firstVariant.properties) return <></>;

    // Find discriminator: the field that has "const" in each variant
    let discriminatorField: string | undefined;
    for (const [fieldName, fieldSchema] of Object.entries(
      firstVariant.properties,
    )) {
      if (fieldSchema.const !== undefined) {
        discriminatorField = fieldName;
        break;
      }
    }

    if (!discriminatorField) return <></>;

    // Get current discriminator value and find matching variant
    const currentValue = value as Record<string, unknown> | undefined;
    const currentDiscriminatorValue = currentValue?.[discriminatorField];

    // Extract variant options from all variants
    const variantOptions = unionVariants
      .map((variant) => {
        const discProp = variant.properties?.[discriminatorField];
        const constValue = discProp?.const;
        if (constValue === undefined) return;
        return String(constValue);
      })
      .filter((v): v is string => v !== undefined);

    // Find the currently selected variant
    const selectedVariant =
      unionVariants.find((variant) => {
        const discProp = variant.properties?.[discriminatorField];
        return discProp?.const === currentDiscriminatorValue;
      }) || unionVariants[0];

    const displayDiscriminatorField =
      discriminatorField.charAt(0).toUpperCase() + discriminatorField.slice(1);

    // Secret→env sibling within the selected variant's object.
    const variantSecretEnv = findSecretEnvSibling({
      properties: selectedVariant.properties,
      values: currentValue,
    });

    return (
      <div className="space-y-3 p-3 border rounded-lg bg-background">
        {/* Discriminator selector */}
        <div className="space-y-2">
          <div>
            <Label htmlFor={`${id}.${discriminatorField}`}>
              {displayDiscriminatorField}
            </Label>
          </div>
          <Select
            value={String(currentDiscriminatorValue || variantOptions[0] || "")}
            onValueChange={(newValue) => {
              // When discriminator changes, reset to new variant with only discriminator set
              const newVariant = unionVariants.find((v) => {
                const discProp = v.properties?.[discriminatorField];
                return (
                  discProp?.const !== undefined &&
                  String(discProp.const) === newValue
                );
              });
              if (newVariant) {
                // Initialize with defaults for the new variant
                const newObj: Record<string, unknown> = {
                  [discriminatorField]: newValue,
                };
                // Set defaults for other properties
                for (const [propKey, propDef] of Object.entries(
                  newVariant.properties || {},
                )) {
                  if (
                    propKey !== discriminatorField &&
                    propDef.default !== undefined
                  ) {
                    newObj[propKey] = propDef.default;
                  }
                }
                onChange(newObj);
              }
            }}
          >
            <SelectTrigger id={`${id}.${discriminatorField}`}>
              <SelectValue
                placeholder={`Select ${displayDiscriminatorField}`}
              />
            </SelectTrigger>
            <SelectContent>
              {variantOptions.map((opt) => (
                <SelectItem key={opt} value={opt}>
                  {opt}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Render other fields from selected variant */}
        {selectedVariant.properties &&
          Object.entries(selectedVariant.properties)
            .filter(([key]) => key !== discriminatorField)
            .map(([key, subSchema]) => (
              <FormField
                key={`${id}.${key}`}
                id={`${id}.${key}`}
                fieldKey={key}
                label={fieldLabel({ key, propSchema: subSchema })}
                propSchema={subSchema}
                value={currentValue?.[key]}
                isRequired={isFieldRequired({
                  key,
                  required: selectedVariant.required,
                  propSchema: subSchema,
                })}
                formValues={formValues}
                optionsResolvers={optionsResolvers}
                resolversDependencyKey={resolversDependencyKey}
                templateProperties={templateProperties}
                templateCompletionProvider={templateCompletionProvider}
                templatableFieldsOnly={templatableFieldsOnly}
                typeDefinitions={typeDefinitions}
                shellEnvVars={shellEnvVars}
                starterTemplates={starterTemplates}
                scriptTestRenderer={scriptTestRenderer}
                secretNames={secretNames}
                acquireTypes={acquireTypes}
                acquireResetKey={acquireResetKey}
                sdkTypes={sdkTypes}
                sdkTypesResetKey={sdkTypesResetKey}
                importablePackages={importablePackages}
                templatePreviewContext={templatePreviewContext}
                siblingSecretEnv={variantSecretEnv}
                path={`${path}.${key}`}
                storedSecretPaths={storedSecretPaths}
                onChange={(val) => onChange({ ...currentValue, [key]: val })}
              />
            ))}
      </div>
    );
  }

  return <></>;
};

/**
 * A single editable row in the array editor. Wraps the rendered item field with
 * a remove button. Removal of a NON-trivial item (one that holds any
 * user-entered value) is gated behind the shared accessible
 * {@link ConfirmationModal}; empty / just-added rows are removed immediately so
 * the common "add then change my mind" flow stays frictionless.
 */
const ArrayItemRow: React.FC<{
  item: unknown;
  label: string;
  /** Object rows get a titled header; a single-input row keeps its own label. */
  isObject: boolean;
  onRemove: () => void;
  children: React.ReactNode;
}> = ({ item, label, isObject, onRemove, children }) => {
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleRemoveClick = () => {
    if (isArrayItemNonTrivial(item)) {
      setConfirmOpen(true);
      return;
    }
    onRemove();
  };

  const removeButton = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={handleRemoveClick}
      aria-label={`Remove ${label}`}
      className="h-7 gap-1 px-2 text-destructive hover:bg-destructive/10 hover:text-destructive/90"
    >
      <Trash className="h-3.5 w-3.5" />
      Remove
    </Button>
  );

  return (
    <div className="group">
      {isObject ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-4 transition-all hover:border-border/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground">{label}</span>
            {removeButton}
          </div>
          {children}
        </div>
      ) : (
        <div className="relative rounded-lg border border-border bg-card p-4 transition-all hover:border-border/80">
          {/* Inside the card, on the label's line - never hanging off a corner. */}
          <div className="absolute right-2 top-2">{removeButton}</div>
          {children}
        </div>
      )}
      <ConfirmationModal
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          onRemove();
        }}
        title="Remove item?"
        message={`This will remove "${label}" and its values. This cannot be undone.`}
        confirmText="Remove"
        variant="danger"
      />
    </div>
  );
};

/**
 * Small discoverability badge shown next to a single-line `x-templatable`
 * field's label. Signals that the field accepts `{{ … }}` templating
 * (`{{ environment.* }}`, `{{ check.* }}`, `{{ system.* }}`) without relying on
 * the field's `.describe()` prose. Kept quiet (muted, bordered) so it reads as
 * an affordance, not a warning.
 */
const TemplatableBadge: React.FC = () => (
  <span
    className="inline-flex items-center gap-1 rounded border border-border bg-surface-inset px-2 py-0.5 text-xs font-medium leading-none text-muted-foreground"
    title="Supports {{ }} templating: {{ environment.* }}, {{ check.* }}, {{ system.* }}"
  >
    <Braces className="h-3 w-3" />
    Templating
  </span>
);

/**
 * Inline preview of a templatable field's rendered output against a sample
 * context. Shown below `x-templatable` string fields when the owning form
 * supplies a `templatePreviewContext`. Pure render (no DOM/Monaco), so it
 * matches the run-time `x-templatable` pass exactly.
 */
const TemplatePreviewLine: React.FC<{
  value: string;
  context: Record<string, unknown>;
}> = ({ value, context }) => {
  if (!value || !value.includes("{{")) return null;
  const rendered = renderTemplatePreview({ value, context });
  return (
    <p className="text-xs text-muted-foreground">
      Preview:{" "}
      <span className="font-mono break-all text-foreground">
        {rendered || "(empty)"}
      </span>
    </p>
  );
};

/**
 * Shared visibility toggle button for secret fields. Centered on the input's
 * vertical midpoint (never a fixed `top-*` offset, which drifts with the
 * control height); `multiline` pins it to the first line of a textarea.
 */
export const VisibilityToggle: React.FC<{
  visible: boolean;
  onToggle: () => void;
  multiline?: boolean;
}> = ({ visible, onToggle, multiline = false }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-label={visible ? "Hide value" : "Show value"}
    aria-pressed={visible}
    data-visibility-toggle=""
    className={
      multiline
        ? "absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground"
        : "absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground"
    }
  >
    {visible ? (
      <EyeOff className="h-4 w-4" aria-hidden="true" />
    ) : (
      <Eye className="h-4 w-4" aria-hidden="true" />
    )}
  </button>
);

/**
 * State for a secret field whose value may be an opaque stored-secret marker
 * (`isStoredSecretMarker`): the read path returned a handle, not the value. The
 * marker text is NEVER displayed. Until the operator chooses Replace, the field
 * shows "Stored secret"; while replacing, an empty input stands in for it and an
 * emptied input falls back to the marker, so untouched means "keep".
 */
function useStoredSecretMarker({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (val: unknown) => void;
}) {
  const [storedMarker, setStoredMarker] = useState<string | undefined>(
    isStoredSecretMarker(value) ? value : undefined,
  );
  const [replacing, setReplacing] = useState(false);
  // Remember the latest marker the field was given (render-phase update, not
  // an effect), so Undo / "Keep stored secret" can restore it.
  if (isStoredSecretMarker(value) && value !== storedMarker) {
    setStoredMarker(value);
  }

  return {
    hasStoredMarker: storedMarker !== undefined,
    showStored: isStoredSecretMarker(value) && !replacing,
    /** The text an input may show: never the marker. */
    inputValue: (raw: string): string => (isStoredSecretMarker(raw) ? "" : raw),
    startReplace: () => setReplacing(true),
    keepStored: () => {
      setReplacing(false);
      if (storedMarker !== undefined) onChange(storedMarker);
    },
    /** Typed input; an emptied input while replacing keeps the stored marker. */
    change: (next: string) => {
      onChange(next === "" && storedMarker !== undefined ? storedMarker : next);
    },
    undoClear: () => {
      setReplacing(false);
      onChange(storedMarker ?? "");
    },
  };
}

/** "Stored secret" box with Replace / Clear. Never shows the marker text. */
const StoredSecretMarkerBox: React.FC<{
  id: string;
  onReplace: () => void;
  onClear: () => void;
}> = ({ id, onReplace, onClear }) => (
  <div
    id={id}
    className="flex items-center justify-between gap-2 rounded-md border border-input bg-surface-inset px-3 py-1.5"
  >
    <span className="text-sm text-muted-foreground">Stored secret</span>
    <div className="flex items-center gap-1.5">
      <Button size="sm" variant="secondary" onClick={onReplace}>
        Replace
      </Button>
      <Button size="sm" variant="ghost" onClick={onClear}>
        Clear
      </Button>
    </div>
  </div>
);

/**
 * Secret field component with password visibility toggle.
 * Extracted to keep hooks at component top level.
 */
const SecretField: React.FC<{
  id: string;
  label: string;
  description?: string;
  help?: FieldHelpContent;
  value: string;
  isRequired?: boolean;
  storedSecret?: boolean;
  clearableSecret?: boolean;
  /** Offer "use a stored secret" (`${{ secrets.NAME }}`). */
  allowReference?: boolean;
  /** Stored secret names to pick from. */
  secretNames?: readonly string[];
  onChange: (val?: unknown) => void;
}> = ({
  id,
  label,
  description,
  help,
  value,
  isRequired,
  storedSecret,
  clearableSecret,
  allowReference,
  secretNames,
  onChange,
}) => {
  const [showPassword, setShowPassword] = useState(false);
  const marker = useStoredSecretMarker({ value, onChange });
  const referenced = allowReference ? secretReferenceName(value) : undefined;
  if (allowReference && referenced !== undefined) {
    return (
      <div className="space-y-2">
        <div>
          <LabelWithHelp htmlFor={id} required={isRequired} help={help} subject={label}>{label}</LabelWithHelp>
          {description && (
            <p className="text-sm text-muted-foreground mt-0.5">{description}</p>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 rounded-md border border-input bg-surface-inset px-3 py-1.5">
          <span id={id} className="text-sm">
            Uses the stored secret <span className="font-mono">{referenced}</span>
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange()}>
            Change
          </Button>
        </div>
      </div>
    );
  }
  const isCleared = isSecretClearSentinel(value);
  // While flagged for clearing, the sentinel is the field value - never show
  // it in the input. A stored-secret marker is never shown either.
  const currentValue = isCleared ? "" : marker.inputValue(value || "");
  const hasExistingValue = currentValue.length > 0;
  const isStored = storedSecret || marker.hasStoredMarker;

  return (
    <div className="space-y-2">
      <div>
        <LabelWithHelp htmlFor={id} required={isRequired} help={help} subject={label}>{label}</LabelWithHelp>
        {description && (
          <p className="text-sm text-muted-foreground mt-0.5">{description}</p>
        )}
      </div>
      {marker.showStored ? (
        <StoredSecretMarkerBox
          id={id}
          onReplace={marker.startReplace}
          onClear={() => onChange(SECRET_CLEAR_SENTINEL)}
        />
      ) : (
        <div className="relative">
          <Input
            id={id}
            type={showPassword ? "text" : "password"}
            value={currentValue}
            onChange={(e) => marker.change(e.target.value)}
            placeholder={
              isCleared
                ? "Secret will be cleared on save"
                : isStored
                  ? "••••••••"
                  : "Enter secret value"
            }
            className="pr-10"
          />
          <VisibilityToggle
            visible={showPassword}
            onToggle={() => setShowPassword(!showPassword)}
          />
        </div>
      )}
      {allowReference && !marker.showStored && (secretNames?.length ?? 0) > 0 && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Or use a stored secret:</span>
          <Select onValueChange={(name) => onChange(secretReference(name))}>
            <SelectTrigger controlSize="sm" className="w-56" aria-label={`Stored secret for ${label}`}>
              <SelectValue placeholder="Pick a stored secret" />
            </SelectTrigger>
            <SelectContent>
              {(secretNames ?? []).map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {!marker.showStored && (
        <StoredSecretControls
          storedSecret={isStored}
          clearableSecret={clearableSecret || marker.hasStoredMarker}
          isCleared={isCleared}
          hasInput={hasExistingValue}
          onClear={() => onChange(SECRET_CLEAR_SENTINEL)}
          onUndoClear={marker.undoClear}
          onKeepStored={marker.hasStoredMarker ? marker.keepStored : undefined}
        />
      )}
    </div>
  );
};

/**
 * A record whose VALUES are secrets: a name and a masked value per entry.
 * Removing an entry removes its stored secret; an entry left blank keeps it.
 */
const SecretRecordField: React.FC<{
  id: string;
  label: string;
  description?: string;
  help?: FieldHelpContent;
  isRequired?: boolean;
  value: Record<string, unknown>;
  path: string;
  storedSecretPaths?: ReadonlySet<string>;
  onChange: (val?: unknown) => void;
}> = ({
  id,
  label,
  description,
  help,
  isRequired,
  value,
  path,
  storedSecretPaths,
  onChange,
}) => {
  const [name, setName] = useState("");
  const newName = name.trim();
  const canAdd = newName !== "" && !Object.hasOwn(value, newName);
  return (
    <div className="space-y-3">
      <div>
        <LabelWithHelp htmlFor={`${id}-new`} required={isRequired} help={help} subject={label}>{label}</LabelWithHelp>
        {description && (
          <p className="text-sm text-muted-foreground mt-0.5">{description}</p>
        )}
      </div>
      {Object.entries(value).map(([key, entry]) => (
        <ArrayItemRow
          key={key}
          item={entry}
          isObject={false}
          label={key}
          onRemove={() =>
            onChange(
              Object.fromEntries(
                Object.entries(value).filter(([other]) => other !== key),
              ),
            )
          }
        >
          <SecretField
            id={`${id}.${key}`}
            label={key}
            value={typeof entry === "string" ? entry : ""}
            storedSecret={storedSecretPaths?.has(`${path}.${key}`)}
            onChange={(next) => onChange({ ...value, [key]: next ?? "" })}
          />
        </ArrayItemRow>
      ))}
      <div className="flex items-center gap-2">
        <Input
          id={`${id}-new`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Name"
          aria-label={`Name of the new entry in ${label}`}
        />
        <Button
          type="button"
          variant="secondary"
          disabled={!canAdd}
          onClick={() => {
            onChange({ ...value, [newName]: "" });
            setName("");
          }}
        >
          <Plus className="h-4 w-4" />
          Add
        </Button>
      </div>
    </div>
  );
};

/**
 * Sub-line beneath a secret input that explains the EDIT-mode "keep existing"
 * behavior and, for an optional stored secret, offers Clear / Undo. Renders
 * nothing in create mode or when the operator is actively typing a new value.
 */
const StoredSecretControls: React.FC<{
  storedSecret?: boolean;
  clearableSecret?: boolean;
  isCleared: boolean;
  hasInput: boolean;
  onClear: () => void;
  onUndoClear: () => void;
  /** Offered while replacing a stored-secret marker: go back to "Stored secret". */
  onKeepStored?: () => void;
}> = ({
  storedSecret,
  clearableSecret,
  isCleared,
  hasInput,
  onClear,
  onUndoClear,
  onKeepStored,
}) => {
  if (isCleared) {
    return (
      <div className="flex items-center gap-2">
        <p className="text-xs text-destructive">
          Stored secret will be removed on save.
        </p>
        <button
          type="button"
          onClick={onUndoClear}
          className="text-xs font-medium text-muted-foreground underline hover:text-foreground"
        >
          Undo
        </button>
      </div>
    );
  }
  const keepButton = onKeepStored ? (
    <button
      type="button"
      onClick={onKeepStored}
      className="text-xs font-medium text-muted-foreground underline hover:text-foreground"
    >
      Keep stored secret
    </button>
  ) : null;
  if (hasInput && keepButton) {
    return <div className="flex items-center gap-2">{keepButton}</div>;
  }
  // Only relevant for a stored secret the operator has not started replacing.
  if (!storedSecret || hasInput) return null;
  return (
    <div className="flex items-center gap-2">
      <p className="text-xs text-muted-foreground">
        A value is stored. Leave empty to keep it.
      </p>
      {clearableSecret && (
        <button
          type="button"
          onClick={onClear}
          className="text-xs font-medium text-destructive underline hover:text-destructive/80"
        >
          Clear
        </button>
      )}
      {keepButton}
    </div>
  );
};

/**
 * Secret textarea field for multi-line secrets (e.g., PEM certificates).
 * Renders a textarea with a visibility toggle and secret-like behavior.
 */
const SecretTextareaField: React.FC<{
  id: string;
  label: string;
  description?: string;
  help?: FieldHelpContent;
  value: string;
  isRequired?: boolean;
  storedSecret?: boolean;
  clearableSecret?: boolean;
  onChange: (val: unknown) => void;
}> = ({
  id,
  label,
  description,
  help,
  value,
  isRequired,
  storedSecret,
  clearableSecret,
  onChange,
}) => {
  const [showContent, setShowContent] = useState(false);
  const marker = useStoredSecretMarker({ value, onChange });
  const isCleared = isSecretClearSentinel(value);
  const currentValue = isCleared ? "" : marker.inputValue(value || "");
  const hasExistingValue = currentValue.length > 0;
  const isStored = storedSecret || marker.hasStoredMarker;
  const placeholder = isCleared
    ? "Secret will be cleared on save"
    : isStored
      ? "Leave empty to keep the stored value"
      : "Paste content here";

  if (marker.showStored) {
    return (
      <div className="space-y-2">
        <div>
          <LabelWithHelp htmlFor={id} required={isRequired} help={help} subject={label}>{label}</LabelWithHelp>
          {description && (
            <p className="text-sm text-muted-foreground mt-0.5">{description}</p>
          )}
        </div>
        <StoredSecretMarkerBox
          id={id}
          onReplace={marker.startReplace}
          onClear={() => onChange(SECRET_CLEAR_SENTINEL)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div>
        <LabelWithHelp htmlFor={id} required={isRequired} help={help} subject={label}>{label}</LabelWithHelp>
        {description && (
          <p className="text-sm text-muted-foreground mt-0.5">{description}</p>
        )}
      </div>
      <div className="relative">
        {showContent ? (
          <Textarea
            id={id}
            value={currentValue}
            onChange={(e) => marker.change(e.target.value)}
            placeholder={placeholder}
            rows={5}
            className="pr-10 font-mono text-xs"
          />
        ) : (
          <Textarea
            id={id}
            value={currentValue ? "••••••••••••••••••••" : ""}
            onChange={(e) => {
              // If user types/pastes into masked field, switch to visible mode
              const newVal = e.target.value.replaceAll("•", "");
              if (newVal) {
                setShowContent(true);
                onChange(newVal);
              }
            }}
            onPaste={(e) => {
              // On paste, switch to visible mode and use pasted content
              e.preventDefault();
              const pastedText = e.clipboardData.getData("text");
              if (pastedText) {
                setShowContent(true);
                onChange(pastedText);
              }
            }}
            placeholder={placeholder}
            rows={3}
            className="pr-10"
            readOnly={!!currentValue}
          />
        )}
        <VisibilityToggle
          visible={showContent}
          onToggle={() => setShowContent(!showContent)}
          multiline
        />
      </div>
      <StoredSecretControls
        storedSecret={isStored}
        clearableSecret={clearableSecret || marker.hasStoredMarker}
        isCleared={isCleared}
        hasInput={hasExistingValue}
        onClear={() => onChange(SECRET_CLEAR_SENTINEL)}
        onUndoClear={marker.undoClear}
        onKeepStored={marker.hasStoredMarker ? marker.keepStored : undefined}
      />
    </div>
  );
};
