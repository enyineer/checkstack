import React, { useState } from "react";
import { Plug } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { SecretsApi, type BackendConfigDto } from "@checkstack/secrets-common";
import {
  Badge,
  Button,
  DynamicForm,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  ResultVerdictLine,
  configSaveErrors,
  listSecretFieldKeys,
  prepareConfigSubmit,
  type FieldErrorMap,
} from "@checkstack/ui";
import { backendEditorSeed, shouldSendConfig } from "./backendConfigCard.logic";
import { simpleTestEnvelope } from "@checkstack/common";

/**
 * Secrets storage settings: choose the active backend and, for a backend with
 * a connection (an external secret store), edit its config. The fields come
 * from the backend's own form (`getBackendConfig` serves it as JSON Schema),
 * so the page, the API and the AI tools validate the same way. Credentials
 * are write-only: blank keeps the stored one. "Test connection" checks the
 * draft without saving it. Rendered inside the Change storage drawer.
 */
export const BackendConfigCard: React.FC<{
  /** The loaded config; the card seeds its form from it once, on mount. */
  config: BackendConfigDto;
  onError: (message: string | null) => void;
}> = ({ config, onError }) => {
  const client = usePluginClient(SecretsApi);
  const setConfig = client.setBackendConfig.useMutation({
    toast: { ok: "Storage saved" },
  });
  const test = client.testBackend.useMutation();

  const [active, setActive] = useState(config.activeBackend);
  const seed = backendEditorSeed({ config, backendId: active });
  const [values, setValues] = useState<Record<string, unknown>>(seed.values);
  const [dirty, setDirty] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [submitted, setSubmitted] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  // Remount the form per backend so its defaults re-seed.
  const [formKey, setFormKey] = useState(0);

  const backend = seed.backend;
  const schema = backend?.configSchema;
  const keepExistingSecretFields = seed.keepExistingSecretFields;

  const selectBackend = (next: string) => {
    setActive(next);
    setValues(backendEditorSeed({ config, backendId: next }).values);
    setDirty(false);
    setFieldErrors({});
    setSubmitted(false);
    setTestResult(null);
    setFormKey((key) => key + 1);
    onError(null);
  };

  /** The config to send, or undefined after showing why it is invalid. */
  const draft = (): Record<string, unknown> | undefined | null => {
    if (!schema) return undefined;
    setSubmitted(true);
    const prepared = prepareConfigSubmit({ schema, value: values, keepExistingSecretFields });
    if (!prepared.ok) {
      setFieldErrors(prepared.errors);
      onError("Fix the highlighted fields.");
      return null;
    }
    setFieldErrors({});
    return prepared.config;
  };

  const showFailure = (error: unknown, fallback: string) => {
    if (!schema) {
      onError(configSaveErrors({ schema: {}, error, fallback }).message ?? fallback);
      return;
    }
    const { fieldErrors: mapped, message } = configSaveErrors({ schema, error, fallback });
    setFieldErrors(mapped);
    onError(message ?? null);
  };

  const handleSave = async () => {
    onError(null);
    setTestResult(null);
    const send = shouldSendConfig({ backend, configured: backend?.configured ?? false, dirty });
    const configDraft = send ? draft() : undefined;
    if (configDraft === null) return;
    try {
      await setConfig.mutateAsync({
        activeBackend: active,
        ...(configDraft ? { config: configDraft } : {}),
      });
      // Don't keep an entered credential in component state.
      setValues((previous) => {
        const next = { ...previous };
        for (const key of listSecretFieldKeys(schema ?? {})) delete next[key];
        return next;
      });
      setDirty(false);
    } catch (error) {
      showFailure(error, "Saving the storage settings failed.");
    }
  };

  const handleTest = async () => {
    onError(null);
    // A configurable backend tests the form as it is (a dry run, not saved).
    const configDraft = draft();
    if (configDraft === null) return;
    try {
      const result = await test.mutateAsync({
        backend: active,
        ...(configDraft ? { config: configDraft } : {}),
      });
      setTestResult(result);
    } catch (error) {
      setTestResult(null);
      showFailure(error, "The connection test failed.");
    }
  };

  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-2">
        <div className="flex items-center gap-3">
          <Label htmlFor="active-backend">Active backend</Label>
          <Select value={active} onValueChange={selectBackend}>
            <SelectTrigger id="active-backend" className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {config.backends.map((entry) => (
                <SelectItem key={entry.id} value={entry.id}>
                  {entry.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {keepExistingSecretFields.length > 0 && (
            <Badge variant="secondary">credential stored</Badge>
          )}
        </div>
        {backend?.description && (
          <p className="text-xs text-muted-foreground">{backend.description}</p>
        )}
      </div>

      {schema && (
        <div id="field-backend-connection" className="rounded-md border border-border bg-surface-inset p-3">
          <DynamicForm
            key={`${active}-${formKey}`}
            schema={schema}
            value={values}
            onChange={(next) => {
              setValues(next);
              setDirty(true);
              setTestResult(null);
              // After a failed attempt, keep the inline errors in step with the edits.
              if (submitted) {
                const prepared = prepareConfigSubmit({
                  schema,
                  value: next,
                  keepExistingSecretFields,
                });
                setFieldErrors(prepared.ok ? {} : prepared.errors);
              }
            }}
            showInlineErrors
            fieldErrors={fieldErrors}
            keepExistingSecretFields={keepExistingSecretFields}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" onClick={handleSave} disabled={setConfig.isPending}>
          <Plug className="h-4 w-4" />
          {setConfig.isPending ? "Saving…" : "Save backend"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={handleTest}
          disabled={test.isPending}
        >
          {test.isPending ? "Testing…" : "Test connection"}
        </Button>
      </div>
      {testResult && (
        <ResultVerdictLine
          subject="Connection test"
          result={simpleTestEnvelope({ success: testResult.ok, message: testResult.message })}
        />
      )}

      <p className="text-xs text-muted-foreground">
        {backend?.writable === false ? (
          <>
            This backend is read-through: secret values are managed in the
            external store and only their names are indexed here. Reference a secret with{" "}
            <code>{"${{ secrets.NAME }}"}</code>.
          </>
        ) : (
          <>
            Secret values are write-only. They are stored encrypted and never
            displayed or returned by the API. Reference a secret with{" "}
            <code>{"${{ secrets.NAME }}"}</code>.
          </>
        )}
      </p>
    </div>
  );
};
