import React from "react";
import { HelpButton, HelpLabel } from "./HelpLabel";
import { Check, Plus, Trash2, X } from "lucide-react";
import {
  Badge,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  Textarea,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TemplateValueInput,
  type TemplateCompletionProvider,
} from "@checkstack/ui";
import type { AutomationDefinition } from "@checkstack/automation-common";
import { useAutomationRegistry, useVariableScope } from "./registry-context";
import {
  describePreviewResult,
  evaluateFilterAgainstSample,
  filterSampleFor,
  flattenSampleValues,
  sampleEventPayload,
} from "./filter-preview.logic";
import {
  createFieldCompletionProvider,
  type CompletionField,
} from "./template-completion";
import {
  EMPTY_FILTER_MODEL,
  OPERATOR_META,
  applyFieldChange,
  applyOperatorChange,
  coerceTextValue,
  fieldValueKind,
  newFilterCondition,
  operatorsForKind,
  parseFilterExpression,
  serializeFilterModel,
  type FieldValueKind,
  type FilterBuilderModel,
  type FilterCondition,
  type FilterLiteral,
  type FilterOperator,
} from "./filter-builder";

/**
 * Build a minimal `AutomationDefinition` that only subscribes to the given
 * trigger and has no actions - feeds `useVariableScope` for a filter field,
 * where the only variables in scope are that event's payload (a trigger
 * filter runs before the run exists; a `wait_for_trigger` filter is
 * evaluated against the INCOMING event alone).
 */
export function buildTriggerFilterDefinition(
  triggerEvent: string,
): AutomationDefinition {
  return {
    name: "_",
    triggers: [{ event: triggerEvent }],
    conditions: [],
    actions: [],
    mode: "single",
    concurrency_scope: "automation",
    max_runs: 1,
  };
}

const ROOT_PATH = [{ slot: "root" as const, index: 0 }];

export interface TriggerFilterFieldProps {
  /** DOM id prefix for the field's controls. */
  id: string;
  /** Qualified event id whose payload the filter is evaluated against. */
  event: string;
  /** Stored bare filter expression (undefined = no filter). */
  value: string | undefined;
  onChange: (next: string | undefined) => void;
  disabled?: boolean;
}

type EditorMode = "builder" | "expression";

/**
 * Filter editor for a trigger / `wait_for_trigger`. Defaults to a
 * structured condition builder (field → operator → typed value rows joined
 * by ALL / ANY) and offers the raw bare expression as an escape hatch.
 *
 * The stored value is always the expression string, so the backend contract
 * is unchanged. A filter that the builder can't represent opens in
 * expression mode and is never rewritten unless the user edits it.
 */
export const TriggerFilterField: React.FC<TriggerFilterFieldProps> = ({
  id,
  event,
  value,
  onChange,
  disabled,
}) => {
  const definition = React.useMemo(
    () => buildTriggerFilterDefinition(event),
    [event],
  );
  const { templateProperties, expressionCompletion } = useVariableScope({
    definition,
    path: ROOT_PATH,
  });
  const { triggers, exampleScope } = useAutomationRegistry();
  const payloadSchema = triggers.find((t) => t.qualifiedId === event)
    ?.payloadSchema;
  // The editor's shared example data: the picked (or latest) run's payload
  // when that run came from this trigger, else the schema example.
  const sample = React.useMemo(
    () =>
      filterSampleFor({
        event,
        scope: exampleScope,
        schemaPayload: sampleEventPayload(payloadSchema),
      }),
    [event, exampleScope, payloadSchema],
  );
  const samplePayload = sample.payload;
  // Show an example value next to each payload field in the field picker, so
  // `trigger.payload.status` reads as `... e.g. "open"` instead of a bare path.
  const fields = React.useMemo<CompletionField[]>(() => {
    const samples = flattenSampleValues(samplePayload);
    return templateProperties.map((p) => {
      const sample = samples.get(p.path);
      return {
        path: p.path,
        templateRef: p.templateRef ?? p.path,
        type: p.type ?? "unknown",
        description: sample
          ? [p.description, `Example: ${sample}`].filter(Boolean).join(" ")
          : p.description,
        enumValues: p.enumValues,
      };
    });
  }, [templateProperties, samplePayload]);
  return (
    <TriggerFilterEditor
      id={id}
      value={value}
      onChange={onChange}
      fields={fields}
      sample={{
        event,
        payload: samplePayload,
        label: sample.label,
        key: sample.key,
      }}
      expressionCompletion={expressionCompletion}
      disabled={disabled}
    />
  );
};

export interface TriggerFilterEditorProps {
  id: string;
  value: string | undefined;
  onChange: (next: string | undefined) => void;
  /** The in-scope payload fields the builder's field picker offers. */
  fields: CompletionField[];
  /** Staged bare-expression completion for the raw expression mode. */
  expressionCompletion: TemplateCompletionProvider;
  /**
   * Example event to test the filter against. Omit to hide the "Test with a
   * sample event" panel.
   */
  sample?: {
    event: string;
    payload: Record<string, unknown>;
    /** Where the example comes from ("From the run at ..."). */
    label?: string;
    /** Changes when the example data does; drops the author's edit. */
    key?: string;
  };
  disabled?: boolean;
}

/**
 * Presentational half of {@link TriggerFilterField}: takes the resolved
 * field list + completion provider as props (no registry access), so the
 * builder / expression switching and value sync are testable in isolation.
 */
export const TriggerFilterEditor: React.FC<TriggerFilterEditorProps> = ({
  id,
  value,
  onChange,
  fields,
  expressionCompletion,
  sample,
  disabled,
}) => {
  // The first render's parse seeds local state; later external changes are
  // handled by the sync effect below.
  const [mode, setMode] = React.useState<EditorMode>(() =>
    parseFilterExpression(value ?? "").ok ? "builder" : "expression",
  );
  const [model, setModel] = React.useState<FilterBuilderModel>(() => {
    const parsed = parseFilterExpression(value ?? "");
    return parsed.ok ? parsed.model : EMPTY_FILTER_MODEL;
  });
  // The last string this component emitted. An incoming value that differs
  // came from elsewhere (YAML view, undo, AI proposal) and must be re-parsed;
  // one that matches is our own echo and must NOT clobber half-built rows.
  const lastEmitted = React.useRef(value ?? "");

  React.useEffect(() => {
    const incoming = value ?? "";
    if (incoming === lastEmitted.current) return;
    lastEmitted.current = incoming;
    const parsed = parseFilterExpression(incoming);
    if (parsed.ok) {
      setModel(parsed.model);
    } else {
      setMode("expression");
    }
  }, [value]);

  const emit = (text: string) => {
    lastEmitted.current = text;
    onChange(text === "" ? undefined : text);
  };

  const updateModel = (next: FilterBuilderModel) => {
    setModel(next);
    emit(serializeFilterModel(next));
  };

  const parsedCurrent = React.useMemo(
    () => parseFilterExpression(value ?? ""),
    [value],
  );
  const builderAvailable = parsedCurrent.ok;

  const switchMode = (next: EditorMode) => {
    if (next === mode) return;
    if (next === "builder") {
      if (!parsedCurrent.ok) return;
      setModel(parsedCurrent.model);
    }
    setMode(next);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <HelpLabel helpId="trigger.filter" htmlFor={`${id}-expression`}>
          Filter
        </HelpLabel>
        <div
          role="group"
          aria-label="Filter editor mode"
          className="flex items-center gap-1"
        >
          <Button
            type="button"
            size="sm"
            variant={mode === "builder" ? "secondary" : "ghost"}
            className="h-7 px-2 text-xs"
            aria-pressed={mode === "builder"}
            disabled={disabled || !builderAvailable}
            title={
              builderAvailable
                ? "Build the filter from conditions"
                : "This expression can't be shown as conditions"
            }
            onClick={() => switchMode("builder")}
          >
            Conditions
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "expression" ? "secondary" : "ghost"}
            className="h-7 px-2 text-xs"
            aria-pressed={mode === "expression"}
            disabled={disabled}
            onClick={() => switchMode("expression")}
          >
            Expression
          </Button>
        </div>
      </div>

      {mode === "builder" ? (
        <FilterBuilder
          id={id}
          model={model}
          fields={fields}
          onChange={updateModel}
          disabled={disabled}
        />
      ) : (
        <div className="space-y-1">
          <TemplateValueInput
            id={`${id}-expression`}
            value={value ?? ""}
            onChange={(next) => emit(next)}
            placeholder='e.g. trigger.payload.severity == "high"'
            mode="expression"
            completionProvider={expressionCompletion}
            disabled={disabled}
          />
          {!parsedCurrent.ok && (value ?? "").trim() !== "" && (
            <p className="text-xs text-muted-foreground">
              {parsedCurrent.reason}
            </p>
          )}
        </div>
      )}
      {sample && (
        <FilterSamplePreview
          key={`${sample.event}|${sample.key ?? ""}`}
          id={id}
          expression={value}
          event={sample.event}
          initialPayload={sample.payload}
          sourceLabel={sample.label}
        />
      )}
    </div>
  );
};

/**
 * Collapsible "Test with a sample event": an editable example payload and a
 * live verdict (would this event fire the trigger?). Nothing runs and nothing
 * is saved. The payload is seeded from the editor's example data (a real run
 * of this trigger, else the trigger's schema) and re-seeded when the trigger
 * event or the example data changes.
 */
const FilterSamplePreview: React.FC<{
  id: string;
  expression: string | undefined;
  event: string;
  initialPayload: Record<string, unknown>;
  sourceLabel?: string;
}> = ({ id, expression, event, initialPayload, sourceLabel }) => {
  const [open, setOpen] = React.useState(false);
  const seeded = React.useMemo(
    () => JSON.stringify(initialPayload, undefined, 2),
    [initialPayload],
  );
  // Until the author edits, the text follows the schema-seeded example; the
  // edit is dropped when the trigger event changes (the parent re-keys us).
  const [edited, setEdited] = React.useState<string | undefined>();
  const text = edited ?? seeded;
  const setText = setEdited;
  const result = React.useMemo(
    () =>
      open
        ? evaluateFilterAgainstSample({ expression, event, payloadText: text })
        : undefined,
    [open, expression, event, text],
  );
  return (
    <div className="space-y-2">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 px-2 text-xs"
        aria-expanded={open}
        aria-controls={`${id}-sample`}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? "Hide sample event" : "Test with a sample event"}
      </Button>
      {open && (
        <div
          id={`${id}-sample`}
          className="space-y-2 rounded-md border border-border bg-surface-inset p-2"
        >
          <div className="flex items-center gap-1">
            <Label className="text-xs" htmlFor={`${id}-sample-payload`}>
              Example event payload (JSON)
            </Label>
            <HelpButton helpId="test.sampleEvent" subject="Sample event" />
          </div>
          {sourceLabel && (
            <p className="text-xs text-muted-foreground">{sourceLabel}</p>
          )}
          <Textarea
            id={`${id}-sample-payload`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            className="min-h-32 font-mono text-xs"
          />
          {result && (
            <p
              role="status"
              data-testid="filter-sample-result"
              data-result={result.kind}
              className={
                result.kind === "match"
                  ? "text-xs text-success"
                  : result.kind === "no-match" || result.kind === "empty"
                    ? "text-xs text-muted-foreground"
                    : "text-xs text-destructive"
              }
            >
              {describePreviewResult(result)}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

// ─── Builder ─────────────────────────────────────────────────────────────

const FilterBuilder: React.FC<{
  id: string;
  model: FilterBuilderModel;
  fields: CompletionField[];
  onChange: (next: FilterBuilderModel) => void;
  disabled?: boolean;
}> = ({ id, model, fields, onChange, disabled }) => {
  const fieldProvider = React.useMemo(
    () => createFieldCompletionProvider({ fields }),
    [fields],
  );
  const fieldByRef = React.useMemo(
    () => new Map(fields.map((f) => [f.templateRef, f])),
    [fields],
  );
  const kindOf = (ref: string): FieldValueKind | undefined => {
    const field = fieldByRef.get(ref.trim());
    return field ? fieldValueKind(field) : undefined;
  };

  const updateRow = (index: number, next: FilterCondition) =>
    onChange({
      ...model,
      conditions: model.conditions.map((c, i) => (i === index ? next : c)),
    });

  return (
    <div className="@container space-y-2 rounded-md border border-border bg-card p-2">
      {model.conditions.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No conditions - the trigger fires for every event.
        </p>
      ) : (
        model.conditions.length > 1 && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Match</span>
            <Select
              value={model.combinator}
              onValueChange={(next) =>
                onChange({ ...model, combinator: next === "or" ? "or" : "and" })
              }
              disabled={disabled}
            >
              <SelectTrigger
                className="h-7 w-20 text-xs"
                aria-label="Combine conditions with"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="and">all</SelectItem>
                <SelectItem value="or">any</SelectItem>
              </SelectContent>
            </Select>
            <span>of these conditions</span>
          </div>
        )
      )}

      {model.conditions.map((condition, index) => {
        const kind = kindOf(condition.field);
        const field = fieldByRef.get(condition.field.trim());
        return (
          <FilterConditionRow
            key={index}
            id={`${id}-condition-${index}`}
            condition={condition}
            kind={kind}
            enumValues={field?.enumValues}
            fieldProvider={fieldProvider}
            // A freshly added row focuses its field picker, which opens the
            // field list straight away.
            autoFocusField={condition.field === ""}
            onChange={(next) => updateRow(index, next)}
            onFieldChange={(nextField) =>
              updateRow(
                index,
                applyFieldChange({
                  condition,
                  field: nextField,
                  previousKind: kind,
                  nextKind: kindOf(nextField),
                }),
              )
            }
            onRemove={() =>
              onChange({
                ...model,
                conditions: model.conditions.filter((_, i) => i !== index),
              })
            }
            disabled={disabled}
          />
        );
      })}

      {!disabled && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs"
          onClick={() =>
            onChange({
              ...model,
              conditions: [...model.conditions, newFilterCondition()],
            })
          }
        >
          <Plus className="mr-1 h-3.5 w-3.5" />
          Add condition
        </Button>
      )}
    </div>
  );
};

const FilterConditionRow: React.FC<{
  id: string;
  condition: FilterCondition;
  kind: FieldValueKind | undefined;
  enumValues?: Array<string | number | boolean>;
  fieldProvider: ReturnType<typeof createFieldCompletionProvider>;
  autoFocusField: boolean;
  onChange: (next: FilterCondition) => void;
  onFieldChange: (field: string) => void;
  onRemove: () => void;
  disabled?: boolean;
}> = ({
  id,
  condition,
  kind,
  enumValues,
  fieldProvider,
  autoFocusField,
  onChange,
  onFieldChange,
  onRemove,
  disabled,
}) => {
  const allowed = operatorsForKind(kind);
  // Keep a legacy operator visible even if the kind wouldn't offer it.
  const operators = allowed.includes(condition.operator)
    ? allowed
    : [...allowed, condition.operator];
  const { arity } = OPERATOR_META[condition.operator];

  return (
    // Container-query grid: the field path gets the widest column and the row
    // stacks (field, operator, value) when the sheet / card is narrow, so a
    // long path like `trigger.payload.status` is never clipped and the hint
    // under it never wraps inside a sliver.
    <div className="grid grid-cols-1 items-start gap-2 @xl:grid-cols-[minmax(0,2fr)_10.5rem_minmax(0,1.3fr)_auto]">
      <div className="min-w-0">
        <TemplateValueInput
          id={`${id}-field`}
          value={condition.field}
          onChange={onFieldChange}
          placeholder="Pick a field"
          mode="expression"
          completionProvider={fieldProvider}
          disabled={disabled}
          autoFocus={autoFocusField}
        />
      </div>
      <Select
        value={condition.operator}
        onValueChange={(next) =>
          onChange(
            applyOperatorChange({
              condition,
              operator: next as FilterOperator,
            }),
          )
        }
        disabled={disabled}
      >
        <SelectTrigger
          className="h-10 w-full text-xs"
          aria-label="Operator"
          id={`${id}-operator`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {operators.map((op) => (
            <SelectItem key={op} value={op}>
              {OPERATOR_META[op].label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {arity !== "none" && (
        <div className="min-w-0">
          {arity === "single" ? (
            <SingleValueInput
              id={`${id}-value`}
              value={condition.value}
              kind={kind}
              enumValues={enumValues}
              onChange={(next) => onChange({ ...condition, value: next })}
              disabled={disabled}
            />
          ) : (
            <MultiValueInput
              id={`${id}-values`}
              values={condition.values ?? []}
              kind={kind}
              enumValues={enumValues}
              onChange={(next) => onChange({ ...condition, values: next })}
              disabled={disabled}
            />
          )}
        </div>
      )}
      {!disabled && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-10 w-10 shrink-0 justify-self-end @xl:col-start-4"
          aria-label="Remove condition"
          onClick={onRemove}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
};

// ─── Value inputs ────────────────────────────────────────────────────────

/** Stable string key for a literal inside a Select. */
function literalKey(value: FilterLiteral): string {
  return JSON.stringify(value);
}

function literalLabel(value: FilterLiteral): string {
  return value === null ? "null" : String(value);
}

const SingleValueInput: React.FC<{
  id: string;
  value: FilterLiteral | undefined;
  kind: FieldValueKind | undefined;
  enumValues?: Array<string | number | boolean>;
  onChange: (next: FilterLiteral | undefined) => void;
  disabled?: boolean;
}> = ({ id, value, kind, enumValues, onChange, disabled }) => {
  const options: FilterLiteral[] | undefined =
    kind === "enum" && enumValues
      ? enumValues
      : kind === "boolean"
        ? [true, false]
        : undefined;

  if (options) {
    // Keep a loaded value that isn't in the option set selectable.
    const all =
      value !== undefined && !options.includes(value)
        ? [...options, value]
        : options;
    return (
      <Select
        value={value === undefined ? "" : literalKey(value)}
        onValueChange={(key) =>
          onChange(all.find((o) => literalKey(o) === key))
        }
        disabled={disabled}
      >
        <SelectTrigger className="h-10 text-xs" id={id} aria-label="Value">
          <SelectValue placeholder="Pick a value" />
        </SelectTrigger>
        <SelectContent>
          {all.map((option) => (
            <SelectItem key={literalKey(option)} value={literalKey(option)}>
              {literalLabel(option)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  return (
    <Input
      id={id}
      aria-label="Value"
      type={kind === "number" ? "number" : "text"}
      value={value === undefined || value === null ? "" : String(value)}
      onChange={(e) => onChange(coerceTextValue({ text: e.target.value, kind }))}
      placeholder="Value"
      disabled={disabled}
      className="font-mono text-sm"
    />
  );
};

const MultiValueInput: React.FC<{
  id: string;
  values: FilterLiteral[];
  kind: FieldValueKind | undefined;
  enumValues?: Array<string | number | boolean>;
  onChange: (next: FilterLiteral[]) => void;
  disabled?: boolean;
}> = ({ id, values, kind, enumValues, onChange, disabled }) => {
  const [draft, setDraft] = React.useState("");

  if (kind === "enum" && enumValues) {
    // Enum: toggle each known member on/off.
    return (
      <div id={id} className="flex flex-wrap gap-1 py-1.5" role="group">
        {enumValues.map((option) => {
          const selected = values.includes(option);
          return (
            <Button
              key={literalKey(option)}
              type="button"
              size="sm"
              variant={selected ? "primary" : "secondary"}
              className="h-7 gap-1 px-2 font-mono text-xs"
              aria-pressed={selected}
              disabled={disabled}
              onClick={() =>
                onChange(
                  selected
                    ? values.filter((v) => v !== option)
                    : [...values, option],
                )
              }
            >
              {selected && <Check className="h-3 w-3" aria-hidden />}
              {literalLabel(option)}
            </Button>
          );
        })}
      </div>
    );
  }

  const commit = () => {
    const literal = coerceTextValue({ text: draft.trim(), kind });
    if (literal === undefined || literal === "") return;
    if (!values.includes(literal)) onChange([...values, literal]);
    setDraft("");
  };

  return (
    <div className="space-y-1">
      <Input
        id={id}
        aria-label="Add value"
        type={kind === "number" ? "number" : "text"}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            commit();
          }
        }}
        onBlur={commit}
        placeholder="Type a value, press Enter"
        disabled={disabled}
        className="font-mono text-sm"
      />
      {values.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {values.map((v) => (
            <Badge
              key={literalKey(v)}
              variant="outline"
              className="gap-1 font-mono text-[11px]"
            >
              {literalLabel(v)}
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Remove ${literalLabel(v)}`}
                  className="rounded-sm hover:text-destructive"
                  onClick={() => onChange(values.filter((x) => x !== v))}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
};
