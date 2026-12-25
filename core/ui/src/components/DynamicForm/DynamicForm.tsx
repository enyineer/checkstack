import React from "react";
import { useIssuesRevealed } from "../EditorPage/issue-reveal";

import type { DynamicFormProps } from "./types";
import { applySchemaConstants, fillForm } from "./utils";
import { isDeepEqual } from "../../hooks/useEditorForm";
import { deriveClientFieldErrors } from "./validation.logic";
import { useStoredSecretPaths } from "./useStoredSecretPaths";
import { fieldIdForPath } from "../field-element";
import { FormBody } from "./FormBody";
import { errorForField, layoutForm } from "./formLayout.logic";
import type { FieldProblem } from "./fieldMessages.logic";
import {
  reportedIssuesToErrors,
  withReportedIssues,
  type ReportedIssues,
} from "./reportedIssues.logic";
import { useFormOptionsResolvers } from "./FormHost";
import { useAjvReady } from "./ajv-loader";

/**
 * DynamicForm generates a form from a JSON Schema: the controlled form
 * without a save bar, for editors that own their own submit (dialogs, the
 * automation step editor). Use `SchemaForm` for a standalone form.
 * Supports all standard JSON Schema types plus custom extensions for
 * secrets, colors, templates, dynamic options, and discriminated unions.
 */
export const DynamicForm: React.FC<DynamicFormProps> = ({
  schema: givenSchema,
  value: givenValue,
  onValueChange,
  onDefaultsFilled,
  onProblemsChange,
  onValidChange,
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
  revealAllErrors: revealProp,
  fieldErrors,
  keepExistingSecretFields: loadedSecretFields,
  idPrefix,
  part,
}) => {
  // Ajv (JSON-Schema validation) loads lazily; start it now so it is ready long
  // before the first submit.
  const validatorReady = useAjvReady();

  // On an editor page the save bar knows about the attempt; elsewhere the
  // caller says so.
  const revealedByPage = useIssuesRevealed();
  const revealAllErrors = revealProp ?? revealedByPage ?? false;

  // A caller may build an equal schema again on every render. Only a different
  // one opens a new form: a default the person cleared must not come back.
  const lastSchema = React.useRef(givenSchema);
  if (lastSchema.current !== givenSchema && !isDeepEqual(lastSchema.current, givenSchema)) {
    lastSchema.current = givenSchema;
  }
  const schema = lastSchema.current;

  // The schema whose defaults were handed to the owner. Until then the form
  // draws the filled value itself, so nothing flickers; afterwards the owner's
  // value is the truth, and a default the person cleared stays cleared.
  const filledFor = React.useRef<typeof schema | undefined>(undefined);
  const value = React.useMemo(() => {
    if (!schema?.properties) return givenValue;
    return filledFor.current === schema
      ? applySchemaConstants({ schema, value: givenValue })
      : fillForm({ schema, value: givenValue });
  }, [schema, givenValue]);
  React.useEffect(() => {
    if (!schema?.properties) return;
    const opening = filledFor.current !== schema;
    filledFor.current = schema;
    if (value === givenValue) return;
    onDefaultsFilled((target) =>
      opening
        ? fillForm({ schema, value: target })
        : applySchemaConstants({ schema, value: target }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the value or the schema changes; a new callback identity must not hand the defaults over again
  }, [schema, value, givenValue]);

  const keepExistingSecretFields = useStoredSecretPaths({
    schema,
    value,
    stored: loadedSecretFields,
  });

  // Track previous validity to avoid redundant callbacks
  const prevValidRef = React.useRef<boolean | undefined>(undefined);

  // Fields the person changed, and of those the ones they left. Before a save
  // attempt only the latter show their problem: nothing shouts while typing.
  const changed = React.useRef(new Set<string>());
  const [left, setLeft] = React.useState<ReadonlySet<string>>(() => new Set());

  // The page's resolvers plus every resolver plugins contributed through
  // `OptionsResolverSlot` (stable identity).
  const resolvers = useFormOptionsResolvers(optionsResolvers);

  // Single source of truth for client-side validation: the same per-field
  // error map drives both the inline messages and the validity boolean
  // (valid iff the map is empty), so what disables the submit button and
  // what the user sees can never disagree. Honors keep-existing secrets.
  // Problems field renderers report themselves (checks across list items).
  const [reported, setReported] = React.useState<ReportedIssues>({});
  const clientErrors = React.useMemo(() => {
    if (!schema || !schema.properties) return {};
    return {
      ...reportedIssuesToErrors({ reported }),
      ...deriveClientFieldErrors({ schema, value, keepExistingSecretFields }),
    };
    // Without the validator most problems are unknown, so its arrival counts as a change.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read through getAjv(), not as a value
  }, [schema, value, keepExistingSecretFields, reported, validatorReady]);

  // Report validity changes.
  React.useEffect(() => {
    if (!onValidChange || !schema || !schema.properties) return;
    const isValid = Object.keys(clientErrors).length === 0;
    if (prevValidRef.current !== isValid) {
      prevValidRef.current = isValid;
      onValidChange(isValid);
    }
  }, [schema, clientErrors, onValidChange]);

  // Report every problem in the order of the fields.
  const reportProblems = React.useRef(onProblemsChange);
  reportProblems.current = onProblemsChange;
  const lastReported = React.useRef("[]");
  React.useEffect(() => {
    if (!reportProblems.current || !schema?.properties) return;
    const problems = problemsInFormOrder({ schema, value, errors: clientErrors, idPrefix });
    const serialized = JSON.stringify(problems);
    if (serialized === lastReported.current) return;
    lastReported.current = serialized;
    reportProblems.current(problems);
  }, [schema, value, clientErrors, idPrefix]);

  // A schema without fields has nothing to draw. A page that wants to say so
  // does it in its own words.
  if (!schema?.properties || Object.keys(schema.properties).length === 0) {
    return null;
  }

  // Inline messages: server-supplied `fieldErrors` (exact key or a nested
  // `key.*` path) always show; the form's own after a save attempt, or for a
  // field the person changed and left.
  const shownErrors: Record<string, string> = {};
  for (const [path, message] of Object.entries(clientErrors)) {
    if (revealAllErrors || left.has(path.split(".")[0] ?? path)) shownErrors[path] = message;
  }
  if (fieldErrors) {
    for (const key of Object.keys(schema.properties)) {
      const serverError = errorForField({ key, errors: fieldErrors });
      if (serverError !== undefined) {
        shownErrors[key] = serverError;
      }
    }
    // Keep the nested paths too (`steps.2.url`): a contributed renderer of a
    // list field shows each message on its own item.
    for (const [path, message] of Object.entries(fieldErrors)) {
      const root = path.split(".")[0];
      if (path !== root && root !== undefined && root in schema.properties) {
        shownErrors[path] = message;
      }
    }
  }

  return (
    <FormBody
      schema={schema}
      value={value}
      errors={shownErrors}
      keepExistingSecretFields={keepExistingSecretFields}
      idPrefix={idPrefix}
      {...(part ? { part } : {})}
      shared={{
        optionsResolvers: resolvers,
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
      }}
      onFieldChange={({ key, value: val }) => {
        changed.current.add(key);
        onValueChange({ ...value, [key]: val });
      }}
      onFieldBlur={(key) => {
        if (changed.current.has(key) && !left.has(key)) setLeft(new Set([...left, key]));
      }}
      onFieldsChange={({ patch }) => onValueChange({ ...value, ...patch })}
      onReportIssues={({ key, issues }) =>
        setReported((current) => withReportedIssues({ current, key, issues }))
      }
    />
  );
};

/** The form's problems as a page lists them: in field order, with the DOM id of each field. */
function problemsInFormOrder({
  schema,
  value,
  errors,
  idPrefix,
}: {
  schema: DynamicFormProps["schema"];
  value: Record<string, unknown>;
  errors: Readonly<Record<string, string>>;
  idPrefix: string | undefined;
}): FieldProblem[] {
  const order = layoutForm({ schema, values: value })
    .flatMap((section) => [...section.fields, ...section.advanced])
    .map((field) => field.key);
  const position = (path: string): number => {
    const index = order.indexOf(path.split(".")[0] ?? path);
    return index === -1 ? order.length : index;
  };
  return Object.entries(errors)
    .map(([path, message]) => ({
      path,
      message,
      kind: "other" as const,
      fieldId: fieldIdForPath({ idPrefix, path }),
    }))
    .toSorted((a, b) => position(a.path) - position(b.path));
}
