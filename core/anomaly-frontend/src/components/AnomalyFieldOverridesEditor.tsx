import React from "react";
import { RotateCcw } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Badge,
  DynamicForm,
  cn,
  usePerformance,
  type JsonSchema,
  Subheading,
} from "@checkstack/ui";
import {
  anomalyFieldConfigForm,
  type AnomalyFieldConfig,
} from "@checkstack/anomaly-common";
import {
  effectiveFieldConfig,
  fieldSummary,
  isFieldOverridden,
  nextFieldOverride,
  rowFormSchema,
  type AnomalyFieldMeta,
} from "./fieldOverrideRow.logic";

interface AnomalyFieldOverridesEditorProps {
  title: string;
  description: string;
  availableFields: AnomalyFieldMeta[];
  fieldOverrides: Record<string, AnomalyFieldConfig>;
  /** The field's new override, or `undefined` to drop it (back to the defaults). */
  onFieldChange: (field: string, override: AnomalyFieldConfig | undefined) => void;
  /** Field problems from the last save, keyed `<field path>.<key>`. */
  fieldErrors?: Record<string, Record<string, string>>;
  parentEnabled: boolean;
  isLocked?: boolean;
}

/**
 * One row per result field of the check. Each row is the per-field form
 * (`anomalyFieldConfigForm` in anomaly-common, the same schema the API, the
 * AI tools and GitOps validate with) rendered by the shared field system,
 * showing the field's effective values; changing a value writes an override,
 * Reset drops it.
 */
export function AnomalyFieldOverridesEditor({
  title,
  description,
  availableFields,
  fieldOverrides,
  onFieldChange,
  fieldErrors,
  parentEnabled,
  isLocked,
}: AnomalyFieldOverridesEditorProps) {
  const baseSchema = React.useMemo(
    () => anomalyFieldConfigForm.toJsonSchema() as JsonSchema,
    [],
  );
  if (availableFields.length === 0) {
    return <></>;
  }

  const overriddenFields = availableFields
    .filter((meta) => isFieldOverridden(fieldOverrides[meta.path]))
    .map((meta) => meta.path);

  return (
    <div className="mt-10 space-y-6">
      <div>
        <Subheading headingLevel={3}>{title}</Subheading>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>

      <Accordion mode="multiple" defaultValue={overriddenFields} className="w-full space-y-3">
        {availableFields.map((meta, index) => (
          <FieldOverrideRow
            key={meta.path}
            index={index}
            meta={meta}
            baseSchema={baseSchema}
            override={fieldOverrides[meta.path]}
            errors={fieldErrors?.[meta.path]}
            disabled={!parentEnabled || !!isLocked}
            canReset={!isLocked}
            onChange={(next) => onFieldChange(meta.path, next)}
          />
        ))}
      </Accordion>
    </div>
  );
}

interface FieldOverrideRowProps {
  index: number;
  meta: AnomalyFieldMeta;
  baseSchema: JsonSchema;
  override: AnomalyFieldConfig | undefined;
  errors: Record<string, string> | undefined;
  disabled: boolean;
  canReset: boolean;
  /** The row's new override; no argument drops it (back to the defaults). */
  onChange: (override?: AnomalyFieldConfig) => void;
}

function FieldOverrideRow({
  index,
  meta,
  baseSchema,
  override,
  errors,
  disabled,
  canReset,
  onChange,
}: FieldOverrideRowProps) {
  const { isLowPower } = usePerformance();
  const value = effectiveFieldConfig({ meta, override });
  const overridden = isFieldOverridden(override);
  const schema = rowFormSchema({ base: baseSchema, meta, value });
  return (
    <AccordionItem
      value={meta.path}
      className={cn(
        "overflow-hidden rounded-lg border bg-card text-card-foreground",
        !isLowPower && "transition-colors duration-200",
        overridden ? "border-primary/40" : "border-border/60",
      )}
    >
      <AccordionTrigger className="px-5 py-4 hover:no-underline">
        <div className="mr-4 flex flex-1 items-center justify-between gap-4">
          <div className="min-w-0 space-y-0.5 text-left">
            {/* Label first (what a person calls the field), its check item
                and the stored result path secondary. */}
            <div
              className={cn(
                "text-sm font-semibold tracking-tight",
                overridden && "text-primary",
              )}
            >
              {meta.label}
              {meta.source && (
                <span className="ml-1.5 font-normal text-muted-foreground">
                  ({meta.source})
                </span>
              )}
            </div>
            <div className="truncate font-mono text-xs text-muted-foreground" title={meta.path}>
              {meta.path}
            </div>
          </div>
          <div className="flex items-center gap-3">
            {overridden && canReset && (
              <span
                role="button"
                tabIndex={0}
                onClick={(event) => {
                  event.stopPropagation();
                  onChange();
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  event.stopPropagation();
                  onChange();
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
                title="Reset this field to its defaults"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </span>
            )}
            {overridden ? (
              <Badge variant={value.enabled === false ? "secondary" : "default"} className="text-xs font-semibold">
                {value.enabled === false ? "Ignored" : "Custom"}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-xs font-semibold">
                Default
              </Badge>
            )}
          </div>
        </div>
      </AccordionTrigger>

      <AccordionContent className="border-t border-border/40 px-5 pb-5 pt-2">
        <div className="mt-4 space-y-5">
          <p className="rounded-md border border-border/40 bg-surface-inset px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            {fieldSummary({ meta, value })}
          </p>
          <fieldset disabled={disabled} className="min-w-0 disabled:opacity-60">
            <DynamicForm
              schema={schema}
              value={value}
              idPrefix={`anomaly-field-${index}`}
              fieldErrors={errors}
              onValueChange={(next) => onChange(nextFieldOverride({ override, previous: value, next }))}
              // A default is not an override: the row shows it and stores nothing.
              onDefaultsFilled={() => {}}
            />
          </fieldset>
        </div>
      </AccordionContent>
    </AccordionItem>
  );
}
