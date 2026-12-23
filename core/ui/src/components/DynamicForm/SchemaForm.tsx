import {
  reportedIssuesToErrors,
  withReportedIssues,
  type ReportedIssues,
} from "./reportedIssues.logic";
import React from "react";
import type { z } from "zod";
import type { FormDefinition } from "@checkstack/common";
import { countLabel, secretsOptionalSchema } from "@checkstack/common";

import { Button } from "../Button";
import { cn, focusRing, linkClass } from "../../utils";
import { useShellBottomBar } from "../../shell-scroll";
import { fieldIdForPath, findFieldElement, focusField } from "../field-element";
import { problemSentence } from "./fieldMessages.logic";
import type { JsonSchema } from "./types";
import { FormBody, type SharedFieldProps } from "./FormBody";
import { useFormOptionsResolvers } from "./FormHost";
import { layoutForm } from "./formLayout.logic";
import { extractDefaults } from "./utils";
import { useStoredSecretPaths } from "./useStoredSecretPaths";
import {
  omitKeepExistingSecrets,
  type FieldErrorMap,
} from "./validation.logic";
import { validateWithZod, visibleProblems } from "./schemaValidation.logic";
import { errorSummary, isDirty, mergeProblems } from "./schemaForm.logic";

export interface SchemaFormProps<
  S extends z.ZodObject,
> extends SharedFieldProps {
  /** The form, declared once with `defineForm` in the owning `*-common`. */
  form: FormDefinition<S>;
  value: Record<string, unknown>;
  onValueChange: (value: Record<string, unknown>) => void;
  /**
   * Called with the parsed value when it passes validation. Blank secrets
   * kept from the stored value (`keepExistingSecretFields`) are omitted.
   * Throwing keeps the form as is; show the reason with `serverErrors`.
   */
  onSubmit: (value: z.output<S>) => void | Promise<void>;
  /**
   * The value the form started from. "Unsaved changes" compares against it;
   * defaults to the first `value` the form received.
   */
  initialValue?: Record<string, unknown>;
  /** Reset to `initialValue`. Shown as "Discard changes" while there are changes. */
  onDiscard?: () => void;
  submitLabel?: string;
  /** Field problems the server reported, by path. Always shown. */
  serverErrors?: FieldErrorMap;
  /** Secret fields stored on the server: blank keeps the stored secret. */
  keepExistingSecretFields?: string[];
  /**
   * `sticky` keeps the save bar at the bottom of the scroll area (default);
   * `none` renders no save bar (the caller saves on change).
   */
  saveBar?: "sticky" | "static" | "none";
  /** Prefix of field DOM ids. Set it when a page shows two forms. */
  idPrefix?: string;
  /**
   * A save the caller runs outside `onSubmit` (a mutation's `isPending`) is
   * in flight: Save reads "Saving..." and is disabled, as for an awaited
   * `onSubmit`.
   */
  pending?: boolean;
  /**
   * The `id` of the `<form>`. Set it when the submit button sits outside the
   * form (a dialog footer with `saveBar="none"`): give that button
   * `type="submit" form={formId}` and it submits this form, with its
   * validation, and Enter in a single-line field submits too.
   */
  formId?: string;
  /**
   * Draw the form (fields and save bar) as ONE opaque bordered card. Pass it
   * when the form sits directly on the page background (a settings tab);
   * leave it off inside a Card, Dialog or Sheet that already frames it.
   */
  card?: boolean;
  /**
   * Save stays off and reads "No changes" until something changed: for the
   * settings of something that already exists.
   */
  requireChanges?: boolean;
  className?: string;
}

/**
 * A complete form from one declaration (`defineForm`): sections, "More
 * options", labelled fields and validation with the exact zod schema the
 * server uses.
 *
 * Errors follow one rule: nothing shouts while you type. A malformed format
 * (URL, email, regular expression) shows when you leave the field; every
 * other problem appears on the first Save, as a summary on top (each line
 * jumps to its field) and inline under each field, then follows your edits
 * live. "More options" opens by itself when it holds an error. Save is never
 * disabled for a problem, so a click always explains what is missing.
 *
 * The save bar is a solid surface with no blur or animation, so it costs
 * nothing on low-power devices.
 */
export function SchemaForm<S extends z.ZodObject>({
  form,
  value: givenValue,
  onValueChange,
  onSubmit,
  initialValue,
  onDiscard,
  submitLabel = "Save changes",
  serverErrors,
  keepExistingSecretFields,
  saveBar = "sticky",
  idPrefix = "field",
  pending = false,
  formId,
  card = false,
  requireChanges = false,
  className,
  optionsResolvers,
  ...shared
}: SchemaFormProps<S>): React.ReactElement {
  const jsonSchema = React.useMemo(
    () => form.toJsonSchema() as JsonSchema,
    [form],
  );
  // The form shows and saves the schema's defaults for keys the value lacks,
  // but never reports them by itself: opening a form changes nothing.
  const value = React.useMemo(
    () => ({ ...extractDefaults(jsonSchema), ...givenValue }),
    [jsonSchema, givenValue],
  );
  const pinnedBarRef = useShellBottomBar();
  const resolvers = useFormOptionsResolvers(optionsResolvers);
  const [submitted, setSubmitted] = React.useState(false);
  const [submittingOwn, setSubmitting] = React.useState(false);
  const submitting = submittingOwn || pending;
  const [blurred, setBlurred] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const summaryRef = React.useRef<HTMLDivElement>(null);
  const [baseline] = React.useState(() => initialValue ?? value);
  // Defaults the form fills in are not changes.
  const startValue = React.useMemo(
    () => ({ ...extractDefaults(jsonSchema), ...(initialValue ?? baseline) }),
    [jsonSchema, initialValue, baseline],
  );

  const keep = useStoredSecretPaths({
    schema: jsonSchema,
    value,
    stored: keepExistingSecretFields,
  });
  // A kept secret may stay blank and a stored one may be cleared, so validate
  // the top-level fields that hold one leniently. The server checks the rest.
  const validationSchema = React.useMemo(() => {
    const base: z.ZodObject = form.schema;
    const roots = new Set(keep.map((path) => path.split(".")[0]));
    if (roots.size === 0) return base;
    const lenient = (secretsOptionalSchema(base) as z.ZodObject).shape;
    return base.extend(
      Object.fromEntries(
        Object.entries(lenient).filter(([key]) => roots.has(key)),
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the field list, not the array identity
  }, [form, keep.join(" ")]);

  // Problems field renderers report themselves (checks across list items).
  const [reported, setReported] = React.useState<ReportedIssues>({});
  const problems = React.useMemo(
    () => [
      ...validateWithZod({
        schema: validationSchema,
        jsonSchema,
        value,
        keepExistingSecretFields: keep,
      }),
      ...Object.entries(reportedIssuesToErrors({ reported })).map(([path, message]) => ({
        path,
        message,
        kind: "other" as const,
      })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keep is covered by validationSchema
    [validationSchema, jsonSchema, value, reported],
  );

  const shown = {
    ...visibleProblems({ problems, submitted, blurred }),
    ...serverErrors,
  };
  const fieldOrder = layoutForm({ schema: jsonSchema, values: value }).flatMap(
    (section) => [
      ...section.fields.map((field) => field.key),
      ...section.advanced.map((field) => field.key),
    ],
  );
  const summary = submitted
    ? errorSummary({
        problems: mergeProblems({ client: problems, server: serverErrors }),
        fieldOrder,
      })
    : [];
  const dirty = isDirty({ value, initialValue: startValue });
  const nothingToSave = requireChanges && !dirty;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (problems.length > 0) {
      // Move focus to the summary so a screen reader announces it and the
      // person sees every problem at once.
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    const toSave = omitKeepExistingSecrets({
      schema: jsonSchema,
      value,
      keepExistingSecretFields: keep,
    });
    const parsed = validationSchema.safeParse(toSave);
    if (!parsed.success) return;
    setSubmitting(true);
    try {
      // The partial schema only relaxes kept secrets, which the server keeps.
      await onSubmit(parsed.data as z.output<S>);
    } catch {
      // The caller reports the reason through `serverErrors` or a toast.
    } finally {
      setSubmitting(false);
    }
  };

  const formSummary =
    problems.length === 0 && form.summary
      ? safeSummary({ form, value })
      : undefined;

  return (
    <form
      id={formId}
      noValidate
      onSubmit={(event) => void handleSubmit(event)}
      className={cn(
        card ? "overflow-hidden rounded-lg border border-border bg-card" : "space-y-6",
        className,
      )}
    >
      <div className={cn("space-y-6", card && "p-4")}>
      {summary.length > 0 && (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="alert"
          aria-labelledby={`${idPrefix}-error-summary-title`}
          className={cn(
            focusRing,
            "rounded-md border border-destructive bg-card p-4",
          )}
        >
          <p
            id={`${idPrefix}-error-summary-title`}
            className="text-sm font-semibold text-destructive"
          >
            {summary.length === 1
              ? "Fix 1 problem to save"
              : `Fix ${countLabel({ count: summary.length, singular: "problem" })} to save`}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {summary.map((item) => (
              <li key={item.path}>
                <a
                  href={`#${fieldIdForPath({ idPrefix, path: item.path })}`}
                  className={cn(linkClass, focusRing, "rounded")}
                  onClick={(event) => {
                    event.preventDefault();
                    const element = findFieldElement({
                      id: fieldIdForPath({ idPrefix, path: item.path }),
                    });
                    if (element) focusField({ element });
                  }}
                >
                  {problemSentence({ schema: jsonSchema, path: item.path, message: item.message })}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      <FormBody
        schema={jsonSchema}
        value={value}
        errors={shown}
        idPrefix={idPrefix}
        keepExistingSecretFields={keep}
        shared={{ ...shared, optionsResolvers: resolvers }}
        onFieldBlur={(key) => {
          if (!blurred.has(key)) setBlurred(new Set([...blurred, key]));
        }}
        onFieldChange={({ key, value: next }) =>
          onValueChange({ ...value, [key]: next })
        }
        onFieldsChange={({ patch }) => onValueChange({ ...value, ...patch })}
        onReportIssues={({ key, issues }) =>
          setReported((current) => withReportedIssues({ current, key, issues }))
        }
      />
      </div>
      {saveBar !== "none" && (
        <div
          ref={saveBar === "sticky" ? pinnedBarRef : undefined}
          className={cn(
            "flex flex-wrap items-center justify-end gap-3 border-t border-border py-3",
            // Without a card of its own the row has the surface it stands on; only
            // a sticky row needs a fill, for the fields that scroll under it.
            card && "bg-card px-4",
            !card && saveBar === "sticky" && "-mx-1 bg-background px-1",
            saveBar === "sticky" && "sticky bottom-0 z-10",
          )}
        >
          {formSummary && (
            <p className="mr-auto line-clamp-2 min-w-0 text-sm text-muted-foreground">
              {formSummary}
            </p>
          )}
          {dirty && (
            <span className="text-sm text-muted-foreground">
              Unsaved changes
            </span>
          )}
          {dirty && onDiscard && (
            <Button
              type="button"
              variant="ghost"
              onClick={onDiscard}
              disabled={submitting}
            >
              Discard changes
            </Button>
          )}
          <Button type="submit" disabled={submitting || nothingToSave}>
            {submitting ? "Saving..." : nothingToSave ? "No changes" : submitLabel}
          </Button>
        </div>
      )}
    </form>
  );
}

function safeSummary<S extends z.ZodObject>({
  form,
  value,
}: {
  form: FormDefinition<S>;
  value: Record<string, unknown>;
}): string | undefined {
  const schema: S = form.schema;
  const parsed = schema.safeParse(value);
  if (!parsed.success || !form.summary) return undefined;
  try {
    return form.summary(parsed.data);
  } catch {
    return undefined;
  }
}
