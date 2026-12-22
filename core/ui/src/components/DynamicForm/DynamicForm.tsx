import React from "react";

import { EmptyState } from "../../index";

import type { DynamicFormProps } from "./types";
import {
  applySchemaDefaults,
} from "./utils";
import { deriveClientFieldErrors } from "./validation.logic";
import { useStoredSecretPaths } from "./useStoredSecretPaths";
import { FormBody } from "./FormBody";
import { errorForField } from "./formLayout.logic";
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
  schema,
  value,
  onChange,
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
  showInlineErrors = false,
  fieldErrors,
  keepExistingSecretFields: loadedSecretFields,
  idPrefix,
  part,
}) => {
  // Ajv (JSON-Schema validation) loads lazily; start it now so it is ready long
  // before the first submit.
  useAjvReady();

  const keepExistingSecretFields = useStoredSecretPaths({
    schema,
    value,
    stored: loadedSecretFields,
  });

  // Track previous validity to avoid redundant callbacks
  const prevValidRef = React.useRef<boolean | undefined>(undefined);

  // Top-level field keys the user has interacted with (touched + blurred).
  // Client-side inline errors only show for touched fields so the form does
  // not nag while the user is still filling it in for the first time.
  const [touched, setTouched] = React.useState<Record<string, boolean>>({});

  // The page's resolvers plus every resolver plugins contributed through
  // `OptionsResolverSlot` (stable identity).
  const resolvers = useFormOptionsResolvers(optionsResolvers);

  // Initialize form with default values from schema
  React.useEffect(() => {
    if (!schema || !schema.properties) return;

    // Only update when a default fills a key the value lacks. Comparing
    // JSON strings fired on key order alone and dirtied pristine editors.
    const filled = applySchemaDefaults({ schema, value });
    if (filled.changed) onChange(filled.value);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Intentional: runs only on schema change. Including onChange would re-fire on parent re-renders; including value would cause an infinite loop since this effect calls onChange(merged)
  }, [schema]);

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
  }, [schema, value, keepExistingSecretFields, reported]);

  // Report validity changes.
  React.useEffect(() => {
    if (!onValidChange || !schema || !schema.properties) return;
    const isValid = Object.keys(clientErrors).length === 0;
    if (prevValidRef.current !== isValid) {
      prevValidRef.current = isValid;
      onValidChange(isValid);
    }
  }, [schema, clientErrors, onValidChange]);

  if (
    !schema ||
    !schema.properties ||
    Object.keys(schema.properties).length === 0
  ) {
    return (
      <EmptyState
        title="No configuration required"
        description="This component doesn't require any configuration."
      />
    );
  }

  // Inline messages: server-supplied `fieldErrors` (exact key or a nested
  // `key.*` path) always show; client errors only when inline errors are
  // enabled AND the field has been touched.
  const shownErrors: Record<string, string> = {};
  if (showInlineErrors) {
    for (const [key, message] of Object.entries(clientErrors)) {
      if (touched[key]) shownErrors[key] = message;
    }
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
        // First interaction marks the field touched so its inline required
        // error can appear (covers touched-then-blanked).
        if (showInlineErrors && !touched[key]) {
          setTouched((prev) => ({ ...prev, [key]: true }));
        }
        onChange({ ...value, [key]: val });
      }}
      onFieldsChange={({ patch }) => onChange({ ...value, ...patch })}
      onReportIssues={({ key, issues }) =>
        setReported((current) => withReportedIssues({ current, key, issues }))
      }
    />
  );
};
