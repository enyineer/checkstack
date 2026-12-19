import React from "react";
import { ChevronRight } from "lucide-react";
import type { FieldIssue } from "@checkstack/frontend-api";

import { FormError } from "../FormError";
import { useDisclosure } from "../Disclosure";
import { cn, focusRing } from "../../utils";
import type { DynamicFormProps, FormFieldProps, JsonSchema } from "./types";
import { fieldLabel, findSecretEnvSibling, isFieldRequired } from "./utils";
import { FormField } from "./FormField";
import {
  changedAdvancedLabels,
  errorForField,
  hasErrorIn,
  layoutForm,
  type FormPart,
  type LaidOutField,
} from "./formLayout.logic";

/** The props every field of a form shares (forwarded to `FormField`). */
export type SharedFieldProps = Pick<
  DynamicFormProps,
  | "optionsResolvers"
  | "resolversDependencyKey"
  | "templateProperties"
  | "templateCompletionProvider"
  | "templatableFieldsOnly"
  | "typeDefinitions"
  | "shellEnvVars"
  | "starterTemplates"
  | "scriptTestRenderer"
  | "secretNames"
  | "acquireTypes"
  | "acquireResetKey"
  | "sdkTypes"
  | "sdkTypesResetKey"
  | "importablePackages"
  | "templatePreviewContext"
>;

export interface FormBodyProps {
  schema: JsonSchema;
  value: Record<string, unknown>;
  /** Called with the changed top-level key and its new value. */
  onFieldChange: (args: { key: string; value: unknown }) => void;
  /**
   * Called with several top-level fields to replace in ONE update (a
   * contributed renderer that keeps a sibling field in step with its own).
   * Omit when the host cannot patch more than one field at once.
   */
  onFieldsChange?: (args: { patch: Readonly<Record<string, unknown>> }) => void;
  /** A contributed renderer reports problems of its field (`reportIssues`). */
  onReportIssues?: (args: { key: string; issues: readonly FieldIssue[] }) => void;
  /** Called when a top-level field loses focus. */
  onFieldBlur?: (key: string) => void;
  /** Shown inline messages by field path. */
  errors?: Readonly<Record<string, string>>;
  keepExistingSecretFields?: readonly string[];
  /** Prefix of field DOM ids (`${idPrefix}-${key}`). */
  idPrefix?: string;
  /** Only this part of the form (see `FormPart`). */
  part?: FormPart;
  shared: SharedFieldProps;
}

/** The DOM id of a top-level field. */
export function fieldDomId({ idPrefix = "field", key }: { idPrefix?: string; key: string }): string {
  return `${idPrefix}-${key}`;
}

/**
 * The field layout shared by `DynamicForm` and `SchemaForm`: sections
 * (`defineForm`), `x-order`, and a per-section "More options" that names the
 * changed values while collapsed and opens by itself when one of its fields
 * shows an error.
 */
export const FormBody: React.FC<FormBodyProps> = ({
  schema,
  value,
  onFieldChange,
  onFieldsChange,
  onReportIssues,
  onFieldBlur,
  errors,
  keepExistingSecretFields,
  idPrefix = "field",
  part,
  shared,
}) => {
  const sections = layoutForm({ schema, values: value, ...(part ? { part } : {}) });
  // The script field and its `x-secret-env` field are top-level siblings in
  // an action config, so resolve the mapping once at the root and forward it
  // to every field; a testable script field passes it to the test panel.
  const rootSecretEnv = findSecretEnvSibling({
    properties: schema.properties ?? {},
    values: value,
  });

  const renderField = ({ key, propSchema }: LaidOutField) => {
    const isRequired = isFieldRequired({ key, required: schema.required, propSchema });
    // EDIT mode: a secret field whose value is stored server-side reads back
    // blank. Flag it so the input shows a "keep existing" hint, and - when
    // the secret is OPTIONAL - a Clear affordance to remove it.
    const storedSecret =
      propSchema["x-secret"] === true && (keepExistingSecretFields?.includes(key) ?? false);
    const id = fieldDomId({ idPrefix, key });
    const fieldError = errorForField({ key, errors });
    const errorId = fieldError ? `${id}-error` : undefined;
    const props: FormFieldProps = {
      ...shared,
      // Prefix the id to prevent DOM clobbering when field names match
      // native DOM properties (e.g. nodeName, tagName).
      id,
      fieldKey: key,
      label: fieldLabel({ key, propSchema }),
      invalid: Boolean(fieldError),
      errorId,
      fieldErrors: errors,
      propSchema,
      value: value[key],
      isRequired,
      formValues: value,
      siblingSecretEnv: rootSecretEnv,
      storedSecret,
      clearableSecret: storedSecret && !isRequired,
      onChange: (val) => onFieldChange({ key, value: val }),
      ...(onFieldsChange ? { onFormChange: onFieldsChange } : {}),
      ...(onReportIssues
        ? { onReportIssues: (issues: readonly FieldIssue[]) => onReportIssues({ key, issues }) }
        : {}),
    };
    // Blur is caught on the wrapper (focus-out bubbles in React), so every
    // control of the field reports it, composite ones included.
    return (
      <div
        key={key}
        className="space-y-1.5"
        onBlur={onFieldBlur ? () => onFieldBlur(key) : undefined}
      >
        <FormField {...props} />
        {fieldError && (
          <FormError id={errorId} className="text-xs">
            {fieldError}
          </FormError>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-8">
      {sections.map((section) => (
        <section
          key={section.id ?? "__default"}
          aria-labelledby={section.title ? `${idPrefix}-section-${section.id}` : undefined}
          className="space-y-6"
        >
          {section.title && (
            <div>
              <h3 id={`${idPrefix}-section-${section.id}`} className="text-sm font-semibold">
                {section.title}
              </h3>
              {section.description && (
                <p className="mt-0.5 text-sm text-muted-foreground">{section.description}</p>
              )}
            </div>
          )}
          {section.fields.map((field) => renderField(field))}
          {section.advanced.length > 0 && (
            <MoreOptions
              id={`${idPrefix}-more-${section.id ?? "default"}`}
              changed={changedAdvancedLabels({ advanced: section.advanced, values: value })}
              hasError={hasErrorIn({ fields: section.advanced, errors: errors ?? {} })}
            >
              {section.advanced.map((field) => renderField(field))}
            </MoreOptions>
          )}
        </section>
      ))}
    </div>
  );
};

/**
 * Collapsible "More options". Collapsed, it names the changed values so
 * nothing set there is hidden; it opens by itself when a field inside shows
 * an error (`hasError` turning true), but the user can ALWAYS fold it again:
 * while folded with an error inside, the summary says so ("has errors"), so
 * the error is never hidden. No animation, so nothing to gate on
 * `usePerformance`.
 */
const MoreOptions: React.FC<{
  id: string;
  changed: string[];
  hasError: boolean;
  children: React.ReactNode;
}> = ({ id, changed, hasError, children }) => {
  const { open, setOpen, triggerProps } = useDisclosure({ defaultOpen: false });
  React.useEffect(() => {
    if (hasError) setOpen(true);
  }, [hasError, setOpen]);
  return (
    <div className="rounded-md border border-border bg-card">
      <button
        {...triggerProps}
        // The form's own id keeps the panel addressable from tests and tours.
        aria-controls={id}
        className={cn(
          focusRing,
          "flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium",
        )}
      >
        <ChevronRight
          aria-hidden
          className={cn("h-4 w-4 shrink-0", open && "rotate-90")}
        />
        <span>More options</span>
        {!open && hasError && (
          <span className="truncate text-xs font-medium text-destructive">
            Has errors
          </span>
        )}
        {!open && !hasError && changed.length > 0 && (
          <span className="truncate text-xs font-normal text-muted-foreground">
            Changed: {changed.join(", ")}
          </span>
        )}
      </button>
      {open && (
        <div id={id} className="space-y-6 border-t border-border px-3 py-4">
          {children}
        </div>
      )}
    </div>
  );
};
