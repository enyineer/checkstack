import React from "react";
import type { FieldIssue } from "@checkstack/frontend-api";
import { Code2, Plus } from "lucide-react";
import { renderTemplatePreview } from "@checkstack/template-engine";
import { type DurationStorageUnit } from "@checkstack/common";
import { fieldKindOf, midSentence } from "@checkstack/common/host";

import {
  Input,
  SuggestInput,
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
  FormRow,
  OptionCard,
  OptionCardGroup,
  SegmentedControl,
} from "../../index";
import { parseFieldHelp } from "../FieldHelp.logic";
import { cn, focusRing, touchHitArea } from "../../utils";
import { useTextDraft } from "../../hooks/useTextDraft";
import type { TemplateValueInputActions } from "../TemplateValueInput";

import type { FormFieldProps, JsonSchemaProperty } from "./types";
import {
  fieldLabel,
  isFieldRequired,
  getCleanDescription,
  NONE_SENTINEL,
  findSecretEnvSibling,
  nestedChildrenRequired,
  coerceNumberInput,
  scopeArrayItemFormValues,
  selectPlaceholder,
} from "./utils";
import { ArrayItemRow } from "./ArrayItemRow";
import { DynamicOptionsField } from "./DynamicOptionsField";
import { PickOrTemplateField } from "./PickOrTemplateField";
import { JsonField } from "./JsonField";
import { isJsonRecord, storedPathsBelow } from "./jsonRecord.logic";
import { StructuredField } from "./StructuredField";
import { MultiTypeEditorField } from "./MultiTypeEditorField";
import { SecretEnvEditor } from "./SecretEnvEditor";
import { TimeZoneField } from "./TimeZoneField";
import { SecretField, SecretRecordField, SecretTextareaField } from "./SecretFields";
import { KeyValueEditor } from "./KeyValueEditor";
import {
  FieldFallbackNotice,
  FieldRendererBoundary,
  useFieldRenderer,
} from "./ContributedField";
import { useFormHost } from "./FormHost";
import { listItemNoun } from "./fieldMessages.logic";
import { fieldHint, isMarkedOptional, type FieldRow } from "./fieldRow.logic";
import { errorForField, issuesForField } from "./formLayout.logic";
import {
  enumOptionLabel,
  fieldPlaceholder,
  recordToPairs,
  pairsToRecord,
  inferredDuration,
  numberRangeHint,
  suggestionKind,
  suggestionValues,
} from "./fieldHints.logic";

/** What `FormField` hands on unchanged to the fields inside its value. */
type InheritedProps = Omit<
  FormFieldProps,
  | "id"
  | "bare"
  | "fieldKey"
  | "label"
  | "propSchema"
  | "value"
  | "isRequired"
  | "isOptional"
  | "path"
  | "siblingSecretEnv"
  | "onFormChange"
  | "onReportIssues"
  | "onChange"
>;

/** The box around the fields of a nested object. */
const NESTED_BOX = "space-y-5 rounded-lg border border-border bg-card p-4";

/** A new entry of a list: the item's default, else an empty value of its type. */
function newListItem(itemSchema: JsonSchemaProperty): unknown {
  if (itemSchema.type === "string") return itemSchema.default ?? "";
  if (itemSchema.type === "number" || itemSchema.type === "integer") return itemSchema.default ?? 0;
  if (itemSchema.type === "boolean") return itemSchema.default ?? false;
  const properties = (itemSchema.oneOf ?? itemSchema.anyOf)?.[0]?.properties;
  return Object.fromEntries(
    Object.entries(properties ?? {}).flatMap(([key, propSchema]) => {
      const initial = propSchema.const ?? propSchema.default;
      return initial === undefined ? [] : [[key, initial]];
    }),
  );
}

/**
 * Recursive field renderer that handles all supported JSON Schema types.
 * Every field is drawn through `FormRow`: label, star or "Optional", one help
 * text, the control, its error. A nested field shows its own error, so a
 * problem always stands under the input it is about.
 */
export const FormField: React.FC<FormFieldProps> = ({
  id,
  bare = false,
  fieldKey,
  label,
  propSchema,
  value,
  isRequired = false,
  isOptional = false,
  onFormChange,
  onReportIssues,
  siblingSecretEnv,
  path,
  onChange,
  ...inherited
}) => {
  const {
    formValues,
    optionsResolvers,
    resolversDependencyKey,
    templateCompletionProvider,
    templatableFieldsOnly,
    secretNames,
    templatePreviewContext,
    storedSecretPaths,
    fieldErrors,
  } = inherited satisfies InheritedProps;
  const description = getCleanDescription(propSchema.description || "");
  const storedSecret = storedSecretPaths?.has(path) ?? false;
  const clearableSecret = storedSecret && !isRequired;
  const host = useFormHost();
  const templateActions = React.useRef<TemplateValueInputActions>(null);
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

  // A fixed key (a discriminator) is set by the form, never by the person.
  if (propSchema.const !== undefined) return null;

  const errorId = `${id}-error`;
  /** The label line for a field that shows `error`. */
  const rowWith = (error: string | undefined): FieldRow => ({
    label,
    required: isRequired,
    optional: isOptional,
    hint: description,
    more: parseFieldHelp(propSchema["x-help"]),
    ...(error === undefined ? {} : { error, errorId }),
  });
  /** A field that draws its value itself also shows a problem deeper inside it. */
  const row = rowWith(errorForField({ key: path, errors: fieldErrors }));
  /** A field made of other fields: each of those shows its own problem. */
  const outerRow = rowWith(fieldErrors?.[path]);
  const problem = {
    invalid: row.error !== undefined,
    "aria-describedby": row.errorId,
  };
  /** The same for the inputs of the kit, which take `ariaDescribedBy`. */
  const kitProblem = { invalid: problem.invalid, ariaDescribedBy: row.errorId };
  const issues = issuesForField({ key: path, errors: fieldErrors });
  const templates =
    templateCompletionProvider &&
    (!templatableFieldsOnly || propSchema["x-templatable"] === true)
      ? templateCompletionProvider
      : undefined;

  // A renderer a plugin contributed for this field's kind (custom kinds, the
  // resource picker, or an override of a built-in kind) draws the control;
  // the form keeps the label, help and error layout.
  if (ContributedRenderer) {
    // A list editor marks each problem on its own entry, so repeating the
    // first one under the whole list would say it twice.
    const own = propSchema.type === "array" ? outerRow : row;
    return (
      <FormRow {...own} htmlFor={id}>
        <FieldRendererBoundary
          fallback={
            <Input
              id={id}
              value={typeof value === "string" ? value : ""}
              onChange={(e) => onChange(e.target.value === "" ? undefined : e.target.value)}
              {...problem}
            />
          }
        >
          <ContributedRenderer
            id={id}
            label={label}
            description={description}
            value={value}
            onChange={(next) => onChange(next)}
            {...(onFormChange ? { onFormChange } : {})}
            {...(onReportIssues ? { reportIssues: stableReport } : {})}
            {...(templateCompletionProvider ? { completionProvider: templateCompletionProvider } : {})}
            required={isRequired}
            invalid={problem.invalid}
            issues={issues}
            errorId={own.errorId}
            schema={propSchema as Record<string, unknown>}
            options={propSchema["x-field-options"] ?? {}}
            formValues={formValues}
            hostValues={host.hostValues ?? {}}
            secretNames={secretNames ?? host.secretNames ?? []}
            templating={
              templates
                ? {
                    renderTemplateInput: ({ value: text, onChange: setText }) => (
                      <TemplateValueInput
                        id={`${id}-template`}
                        value={text}
                        onValueChange={setText}
                        placeholder="{{ trigger.payload.… }} or an id"
                        completionProvider={templates}
                      />
                    ),
                  }
                : undefined
            }
          />
        </FieldRendererBoundary>
      </FormRow>
    );
  }

  // A resource field or a plugin kind whose renderer is not loaded (yet):
  // keep the form usable with the kind's plain input and say why.
  if (propSchema["x-resource"] !== undefined || propSchema["x-field-kind"] !== undefined) {
    const multiple = propSchema["x-resource"]?.multiple === true;
    const structured = propSchema["x-resource"] === undefined && propSchema.type !== "string";
    const placed = issues.filter((issue) => issue.path.length > 0);
    // The editor lists problems with their place ("Step 2, URL: ..."), so the
    // row does not repeat them without it.
    const structuredRow = placed.length > 0 ? { ...outerRow, error: undefined } : outerRow;
    return (
      <FormRow {...(structured ? structuredRow : row)} htmlFor={id}>
        <div className="space-y-2">
          {structured ? (
            <StructuredField
              id={id}
              label={label}
              value={value}
              propSchema={propSchema}
              onChange={(val) => onChange(val)}
              invalid={problem.invalid}
              errorId={outerRow.errorId}
              issues={placed}
              shownError={outerRow.error}
              onProblem={(message) =>
                onReportIssues?.(message === undefined ? [] : [{ path: [], message }])
              }
            />
          ) : (
            <IdInput
              id={id}
              multiple={multiple}
              value={value}
              onChange={onChange}
              {...problem}
            />
          )}
          <FieldFallbackNotice>
            {propSchema["x-resource"]
              ? "The picker is not available here; enter the id."
              : "This field's editor is not available here; edit the value as text."}
          </FieldFallbackNotice>
        </div>
      </FormRow>
    );
  }

  // Dynamic options via resolver
  const resolverName = propSchema["x-options-resolver"];
  if (resolverName && optionsResolvers) {
    const numeric =
      propSchema.type === "number" || propSchema.type === "integer" ? propSchema.type : undefined;
    const picker = {
      id,
      label,
      description,
      value,
      isRequired,
      invalid: problem.invalid,
      errorId: row.errorId,
      resolverName,
      dependsOn: propSchema["x-depends-on"],
      searchable: propSchema["x-searchable"] === true,
      optionsStyle: propSchema["x-options-style"],
      formValues,
      optionsResolvers,
      resolversDependencyKey,
      onChange,
    };
    // In a templating form (the automation editor) a picked id can also be a
    // template - offer pick-or-template, under the same rule string fields use
    // for template autocomplete.
    if (templates && !numeric) {
      return <PickOrTemplateField {...picker} row={row} templateCompletionProvider={templates} />;
    }
    return (
      <FormRow {...row} htmlFor={id}>
        <DynamicOptionsField {...picker} valueType={numeric} />
      </FormRow>
    );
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
    const hint = typeof durationHint === "object" ? durationHint : undefined;
    const common = {
      id,
      presets: hint?.presets,
      min: hint?.min,
      max: hint?.max,
      ...kitProblem,
    };
    return (
      <FormRow {...row} htmlFor={id}>
        {hint && hint.storedAs !== "object" ? (
          <DurationInput
            {...common}
            storedAs={hint.storedAs as DurationStorageUnit}
            value={typeof value === "number" ? value : null}
            onValueChange={(next: number | null) => onChange(next ?? undefined)}
          />
        ) : (
          <DurationInput
            {...common}
            value={(value as DurationValue | undefined) ?? null}
            onValueChange={(next) => onChange(next ?? undefined)}
          />
        )}
      </FormRow>
    );
  }

  // Enum handling
  if (propSchema.enum) {
    const enumValues = propSchema.enum;
    const labels = propSchema["x-enum-labels"];
    const style = propSchema["x-enum-style"] ?? "select";
    const current = (value as string) || (propSchema.default as string | undefined) || "";
    if (style === "segmented" && enumValues.length <= 5) {
      return (
        <FormRow {...row} htmlFor={id} group>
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
        </FormRow>
      );
    }
    if (style === "cards") {
      return (
        <FormRow {...row} htmlFor={id} group>
          <OptionCardGroup
            ariaLabel={label}
            columns={2}
            value={current}
            onValueChange={(next) => onChange(next)}
          >
            {enumValues.map((opt) => (
              <OptionCard
                key={opt}
                value={opt}
                title={enumOptionLabel({ value: opt, labels })}
                description={labels?.[opt]?.description}
              />
            ))}
          </OptionCardGroup>
        </FormRow>
      );
    }
    return (
      <FormRow {...row} htmlFor={id}>
        <Select
          value={current}
          onValueChange={(val) => onChange(val === NONE_SENTINEL ? undefined : val)}
        >
          <SelectTrigger id={id} aria-invalid={problem.invalid} aria-describedby={row.errorId}>
            <SelectValue placeholder={selectPlaceholder(label)} />
          </SelectTrigger>
          <SelectContent>
            {/* A field with a default is never empty: "None" would fall back to it. */}
            {!isRequired && propSchema.default === undefined && (
              <SelectItem value={NONE_SENTINEL} className="text-muted-foreground">
                None
              </SelectItem>
            )}
            {enumValues.map((opt: string) => (
              <SelectItem key={opt} value={opt} description={labels?.[opt]?.description}>
                {enumOptionLabel({ value: opt, labels })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormRow>
    );
  }

  // String
  if (propSchema.type === "string") {
    const text = typeof value === "string" ? value : "";
    const isTemplatable = propSchema["x-templatable"] === true;
    const preview = isTemplatable && templatePreviewContext && (
      <TemplatePreviewLine value={text} context={templatePreviewContext} />
    );

    if (propSchema["x-time-zone"]) {
      return (
        <FormRow {...row} htmlFor={id}>
          <TimeZoneField
            id={id}
            value={value}
            isRequired={isRequired}
            invalid={problem.invalid}
            errorId={row.errorId}
            onChange={onChange}
          />
        </FormRow>
      );
    }

    // Multi-type editor field (x-editor-types)
    const editorTypes = propSchema["x-editor-types"];
    if (editorTypes && editorTypes.length > 0) {
      return (
        <div className="space-y-1.5">
          <MultiTypeEditorField
            id={id}
            row={row}
            value={(value as string | undefined) ?? null}
            editorTypes={editorTypes}
            templateProperties={inherited.templateProperties}
            typeDefinitions={inherited.typeDefinitions}
            shellEnvVars={inherited.shellEnvVars}
            starterTemplates={inherited.starterTemplates}
            scriptTestRenderer={
              propSchema["x-script-testable"] === true ? inherited.scriptTestRenderer : undefined
            }
            acquireTypes={inherited.acquireTypes}
            acquireResetKey={inherited.acquireResetKey}
            sdkTypes={inherited.sdkTypes}
            sdkTypesResetKey={inherited.sdkTypesResetKey}
            importablePackages={inherited.importablePackages}
            fieldId={id}
            siblingSecretEnv={siblingSecretEnv}
            onValueChange={(next) => onChange(next ?? undefined)}
          />
          {preview}
        </div>
      );
    }

    const isTextarea =
      propSchema.format === "textarea" ||
      propSchema["x-multiline"] === true ||
      propSchema.description?.includes("[textarea]");

    if (propSchema["x-secret"]) {
      const secret = {
        id,
        row,
        value: text,
        propSchema,
        storedSecret,
        clearableSecret,
        onChange,
      };
      // Multi-line secrets (e.g. PEM certificates) get a text area.
      return isTextarea ? (
        <SecretTextareaField {...secret} />
      ) : (
        <SecretField
          {...secret}
          allowReference={propSchema["x-secret-reference"] === true}
          secretNames={secretNames ?? host.secretNames}
        />
      );
    }

    if (isTextarea) {
      return (
        <FormRow {...row} htmlFor={id}>
          <Textarea
            id={id}
            value={text}
            onChange={(e) => onChange(e.target.value)}
            placeholder={fieldPlaceholder({ propSchema })}
            aria-invalid={problem.invalid}
            aria-describedby={row.errorId}
            rows={5}
          />
        </FormRow>
      );
    }

    if (propSchema["x-color"]) {
      return (
        <FormRow {...row} htmlFor={id}>
          <ColorPicker
            id={id}
            value={text}
            onValueChange={(val) => onChange(val)}
            placeholder={
              propSchema.default
                ? String(propSchema.default)
                : // eslint-disable-next-line checkstack/porcelain-visual-rules -- placeholder text of a color input, not styling
                  "#000000"
            }
          />
        </FormRow>
      );
    }

    // When a completion provider is supplied the field gets a
    // TemplateValueInput wired to it for `{{ … }}` autocomplete; without one,
    // the bare Input. `templatableFieldsOnly` restricts the provider to fields
    // marked `x-templatable` (the health-check editor); the default applies it
    // to every string field (the automation editor).
    const placeholder = fieldPlaceholder({ propSchema });
    const suggestionOf = suggestionKind({ fieldKey, propSchema });
    const suggestions = suggestionOf ? suggestionValues({ kind: suggestionOf }) : undefined;
    return (
      <FormRow
        {...row}
        htmlFor={id}
        action={
          templates && (
            <InsertVariableButton
              subject={label}
              onClick={() => templateActions.current?.insertVariable()}
            />
          )
        }
      >
        {templates ? (
          <TemplateValueInput
            id={id}
            value={text}
            onValueChange={(next) => onChange(next)}
            placeholder={placeholder}
            completionProvider={templates}
            actionsRef={templateActions}
            {...kitProblem}
          />
        ) : suggestions ? (
          <SuggestInput
            id={id}
            value={text}
            onValueChange={onChange}
            placeholder={placeholder}
            suggestions={suggestions}
            {...problem}
          />
        ) : (
          <Input
            id={id}
            value={text}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            {...problem}
          />
        )}
        {preview}
      </FormRow>
    );
  }

  // A plain number whose key names its time unit (`timeoutMs`,
  // `retentionDays`) is a time span: edit it as one, stored as before.
  const inferredSpan = inferredDuration({ key: fieldKey, propSchema });
  if (inferredSpan) {
    return (
      <FormRow {...row} htmlFor={id}>
        <DurationInput
          id={id}
          storedAs={inferredSpan.storedAs}
          min={inferredSpan.min}
          max={inferredSpan.max}
          value={typeof value === "number" ? value : null}
          // An unset field is absent from the config, never stored as `null`.
          onValueChange={(next) =>
            onChange(
              next !== null && propSchema.type === "integer" ? Math.round(next) : (next ?? undefined),
            )
          }
          {...kitProblem}
        />
      </FormRow>
    );
  }

  // Number. The bounds are the schema's: they stand in the help text and are
  // reported inline by the form's validation, never by the browser.
  if (propSchema.type === "number" || propSchema.type === "integer") {
    return (
      <FormRow
        {...row}
        hint={fieldHint({ description, range: numberRangeHint({ propSchema }) })}
        htmlFor={id}
      >
        <div className="flex items-center gap-2">
          <Input
            id={id}
            type="number"
            value={typeof value === "number" || typeof value === "string" ? value : ""}
            onChange={(e) =>
              onChange(
                coerceNumberInput({
                  raw: e.target.value,
                  isInteger: propSchema.type === "integer",
                }),
              )
            }
            placeholder={fieldPlaceholder({ propSchema })}
            className={propSchema["x-unit"] ? "w-40" : undefined}
            {...problem}
          />
          {propSchema["x-unit"] && (
            <span className="text-sm text-muted-foreground">{propSchema["x-unit"]}</span>
          )}
        </div>
      </FormRow>
    );
  }

  // Boolean
  if (propSchema.type === "boolean") {
    return (
      // Never marked required: a switch always has a value.
      <FormRow {...row} required={false} htmlFor={id} inline>
        <Toggle
          id={id}
          checked={value === undefined ? propSchema.default === true : value === true}
          onCheckedChange={(checked) => onChange(checked)}
        />
      </FormRow>
    );
  }

  // Key-value record (headers, labels) declared with `field.keyValue`.
  if (propSchema.type === "object" && propSchema["x-key-value"]) {
    const { keyLabel = "Key", valueLabel = "Value" } = propSchema["x-key-value"];
    return (
      <FormRow {...row} htmlFor={id} group>
        <KeyValueEditor
          id={id}
          value={recordToPairs(value)}
          onValueChange={(pairs) => onChange(pairsToRecord(pairs))}
          keyPlaceholder={keyLabel}
          valuePlaceholder={valueLabel}
          keyLabel={keyLabel}
          valueLabel={valueLabel}
          emptyText={emptyListText(label)}
        />
      </FormRow>
    );
  }

  // Secret -> env mapping: a dedicated editor (env name + secret-name
  // picker) instead of the raw JSON record fallback.
  if (
    propSchema.type === "object" &&
    propSchema.additionalProperties &&
    propSchema["x-secret-env"]
  ) {
    return (
      <FormRow {...row} htmlFor={id} group>
        <SecretEnvEditor
          id={id}
          value={(value as Record<string, string> | undefined) ?? {}}
          secretNames={secretNames}
          onValueChange={(next) => onChange(next)}
        />
      </FormRow>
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
        row={row}
        value={(value as Record<string, unknown> | undefined) ?? {}}
        path={path}
        storedSecretPaths={storedSecretPaths}
        onChange={onChange}
      />
    );
  }

  if (isJsonRecord(propSchema)) {
    const storedBelow = storedPathsBelow({ path, stored: storedSecretPaths ?? [] });
    return (
      <FormRow {...row} htmlFor={id}>
        <JsonField
          id={id}
          label={label}
          value={value as Record<string, unknown> | string | undefined}
          propSchema={propSchema}
          shownError={row.error}
          storedSecretPaths={storedBelow}
          onChange={(val) => onChange(val)}
          onInvalid={(typed) => onChange(typed)}
        />
        {storedBelow.length > 0 && (
          <p className="mt-1 text-xs text-muted-foreground">
            Stored and hidden: {storedBelow.join(", ")}. Leave them out to keep
            them.
          </p>
        )}
      </FormRow>
    );
  }

  // Object (Nested Form)
  if (propSchema.type === "object" && propSchema.properties) {
    const values = value as Record<string, unknown> | undefined;
    const { properties, required } = propSchema;
    // An OPTIONAL nested object (e.g. an opt-in spend cap) only marks its
    // schema-required children with `*` once the operator starts providing the
    // object; while empty, supplying it is optional. A required object always
    // marks them. (See nestedChildrenRequired.)
    const childrenRequired = nestedChildrenRequired({
      objectRequired: isRequired,
      objectValue: value,
    });
    // Resolve the secret→env sibling within THIS object so a nested
    // testable script field forwards the right mapping to the test panel.
    const nestedSecretEnv = findSecretEnvSibling({ properties, values });
    const children = Object.entries(properties)
      .filter(([, subSchema]) => !subSchema["x-hidden"])
      .map(([key, subSchema]) => (
        <FormField
          {...inherited}
          key={key}
          id={`${id}.${key}`}
          fieldKey={key}
          label={fieldLabel({ key, propSchema: subSchema })}
          propSchema={subSchema}
          value={values?.[key]}
          isRequired={childrenRequired && isFieldRequired({ key, required, propSchema: subSchema })}
          isOptional={childrenRequired && isMarkedOptional({ key, schema: { properties, required } })}
          siblingSecretEnv={nestedSecretEnv}
          path={`${path}.${key}`}
          onChange={(val) => onChange({ ...values, [key]: val })}
        />
      ));
    if (bare) return <div className="space-y-5">{children}</div>;
    return (
      <FormRow {...outerRow} htmlFor={id} group>
        <div className={NESTED_BOX}>{children}</div>
      </FormRow>
    );
  }

  // Array support
  if (propSchema.type === "array") {
    const items = Array.isArray(value) ? (value as unknown[]) : [];
    const itemSchema = propSchema.items;
    if (!itemSchema) return null;

    // Rows are named by the singular noun ("Namespace 1"), never the plural
    // field label plus a hash ("Namespaces #1"); the add button says what it
    // adds ("Add namespace"). It stands under the list, where the new row
    // appears, so the help text keeps the full width on a phone.
    const itemNoun = listItemNoun({ label, propSchema });
    return (
      <FormRow {...outerRow} htmlFor={id} group>
        <div className="space-y-3">
          {items.length === 0 && (
            <p className="text-xs text-muted-foreground">{emptyListText(label)}</p>
          )}
          {items.map((item: unknown, index: number) => (
            <ArrayItemRow
              key={index}
              item={item}
              isObject={itemSchema.type === "object"}
              label={`${itemNoun} ${index + 1}`}
              onRemove={() => onChange(items.toSpliced(index, 1))}
            >
              <FormField
                {...inherited}
                id={`${id}[${index}]`}
                bare
                label={`${itemNoun} ${index + 1}`}
                propSchema={itemSchema}
                value={item}
                // An entry is there because the person added it: its fields count.
                isRequired={itemSchema.type === "object"}
                // Row-scope the form values so a resolver inside this item can
                // read its OWN row's siblings (a filter row's value list that
                // depends on that row's key) alongside the whole-form values.
                formValues={scopeArrayItemFormValues({ formValues, item })}
                path={`${path}.${index}`}
                onChange={(val) => onChange(items.with(index, val))}
              />
            </ArrayItemRow>
          ))}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onChange([...items, newListItem(itemSchema)])}
            className="gap-1"
          >
            <Plus className="h-4 w-4" aria-hidden />
            Add {midSentence({ text: itemNoun })}
          </Button>
        </div>
      </FormRow>
    );
  }

  // Discriminated Union (oneOf/anyOf) with object variants
  const variants = propSchema.oneOf ?? propSchema.anyOf;
  // The discriminator is the property with a `const` in each variant.
  const discriminator = Object.entries(variants?.[0]?.properties ?? {}).find(
    ([, fieldSchema]) => fieldSchema.const !== undefined,
  )?.[0];
  if (!variants || discriminator === undefined) {
    // Never leave the field out silently: nobody could tell what is missing.
    return (
      <FormRow {...outerRow} htmlFor={id} group>
        <p data-unsupported-field={path} className="text-sm text-muted-foreground">
          This setting cannot be edited here.
        </p>
      </FormRow>
    );
  }

  const values = value as Record<string, unknown> | undefined;
  const constOf = (variant: JsonSchemaProperty): unknown =>
    variant.properties?.[discriminator]?.const;
  const selected =
    variants.find((variant) => constOf(variant) === values?.[discriminator]) ?? variants[0];
  const discriminatorSchema = selected.properties?.[discriminator];
  const discriminatorLabel = fieldLabel({ key: discriminator, propSchema: discriminatorSchema });
  const discriminatorId = `${id}.${discriminator}`;
  // Secret→env sibling within the selected variant's object.
  const variantSecretEnv = findSecretEnvSibling({ properties: selected.properties ?? {}, values });

  const body = (
    <>
      <FormRow label={discriminatorLabel} htmlFor={discriminatorId}>
        <Select
          value={String(constOf(selected) ?? "")}
          onValueChange={(next) => {
            const variant = variants.find((entry) => String(constOf(entry)) === next);
            if (!variant) return;
            // Another kind is another value: only its key and defaults.
            onChange(newListItem({ oneOf: [variant] }));
          }}
        >
          <SelectTrigger id={discriminatorId}>
            <SelectValue placeholder={selectPlaceholder(discriminatorLabel)} />
          </SelectTrigger>
          <SelectContent>
            {variants.flatMap((variant) => {
              const option = constOf(variant);
              if (option === undefined) return [];
              return [
                <SelectItem key={String(option)} value={String(option)}>
                  {enumOptionLabel({
                    value: String(option),
                    labels: variant.properties?.[discriminator]?.["x-enum-labels"],
                  })}
                </SelectItem>,
              ];
            })}
          </SelectContent>
        </Select>
      </FormRow>
      {Object.entries(selected.properties ?? {})
        .filter(([key]) => key !== discriminator)
        .map(([key, subSchema]) => (
          <FormField
            {...inherited}
            key={`${id}.${key}`}
            id={`${id}.${key}`}
            fieldKey={key}
            label={fieldLabel({ key, propSchema: subSchema })}
            propSchema={subSchema}
            value={values?.[key]}
            isRequired={isFieldRequired({ key, required: selected.required, propSchema: subSchema })}
            isOptional={isMarkedOptional({ key, schema: selected })}
            siblingSecretEnv={variantSecretEnv}
            path={`${path}.${key}`}
            onChange={(val) =>
              // The first variant shows while nothing is stored; an edit in it
              // stores its key too.
              onChange({ [discriminator]: constOf(selected), ...values, [key]: val })
            }
          />
        ))}
    </>
  );
  if (bare) return <div className={NESTED_BOX}>{body}</div>;
  return (
    <FormRow {...outerRow} htmlFor={id} group>
      <div className={NESTED_BOX}>{body}</div>
    </FormRow>
  );
};

const idsOf = ({ text, multiple }: { text: string; multiple: boolean }) => {
  if (!multiple) return text === "" ? undefined : text;
  const ids = text.split(",").map((part) => part.trim()).filter(Boolean);
  return ids.length === 0 ? undefined : ids;
};

/** The plain input of a resource field whose picker is not loaded: one id, or several with commas. */
const IdInput: React.FC<
  Pick<React.ComponentProps<typeof Input>, "id" | "invalid" | "aria-describedby"> & {
    multiple: boolean;
    value: unknown;
    onChange: (value: unknown) => void;
  }
> = ({ multiple, value, onChange, ...input }) => {
  const typed = useTextDraft<unknown>({
    value,
    toText: (stored) =>
      multiple && Array.isArray(stored)
        ? stored.join(", ")
        : !multiple && typeof stored === "string"
          ? stored
          : "",
    parse: (text) => idsOf({ text, multiple }),
    onValueChange: onChange,
  });
  return (
    <Input
      {...input}
      value={typed.text}
      onChange={(event) => typed.setText(event.target.value)}
      onBlur={typed.settle}
      placeholder={multiple ? "Ids, separated by commas" : "Id"}
    />
  );
};

/** "No namespaces yet." */
function emptyListText(label: string): string {
  return `No ${midSentence({ text: label })} yet.`;
}

/**
 * Opens the variable list at the caret. It shows while the field (or the
 * button itself) has the focus, so a form of many fields stays quiet. The
 * label line has a fixed height, so nothing moves when it appears.
 */
const InsertVariableButton: React.FC<{ subject: string; onClick: () => void }> = ({
  subject,
  onClick,
}) => (
  <button
    type="button"
    aria-label={`Insert variable into ${subject}`}
    // Keep the caret in the input: the variable goes there.
    onMouseDown={(event) => event.preventDefault()}
    onClick={onClick}
    className={cn(
      focusRing,
      touchHitArea,
      "inline-flex h-5 shrink-0 items-center gap-1 rounded-sm px-1.5 text-xs text-muted-foreground opacity-0 hover:bg-hover hover:text-foreground focus-visible:opacity-100 group-focus-within/row:opacity-100",
    )}
  >
    <Code2 className="h-3 w-3" aria-hidden />
    Insert variable
  </button>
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
    <p className="mt-1 text-xs text-muted-foreground">
      Preview:{" "}
      <span className="font-mono break-words text-foreground">
        {rendered || "(empty)"}
      </span>
    </p>
  );
};

