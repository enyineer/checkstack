import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Plug } from "lucide-react";
import {
  userFacingErrorText,
  resolveRoute,
  simpleTestEnvelope,
  type ConnectionTestResult,
  doneText,
  CHANGES_SAVED,
  editorTitle,
} from "@checkstack/common";
import {
  accessApiRef,
  isObjectMissing,
  readyData,
  useApi,
  useBreadcrumbLabel,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  IntegrationApi,
  integrationContract,
  integrationRoutes,
  type IntegrationProviderInfo,
  type ProviderConnectionRedacted,
} from "@checkstack/integration-common";
import {
  NotFound,
  Button,
  DynamicForm,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  EmptyState,
  type FieldErrorMap,
  type JsonSchema,
  FormError,
  Input,
  Label,
  LoadingSkeleton,
  PageLayout,
  QueryErrorState,
  ResultVerdictLine,
  Spinner,
  StatusBadge,
  applySchemaDefaults,
  configSaveErrors,
  prepareConfigSubmit,
  useAjvReady,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
} from "@checkstack/ui";
import { presentConnectionStatus } from "../components/connectionStatus.logic";
import {
  CONNECTION_EDITOR_PREFIX,
  CONNECTION_FIELD_PREFIX,
  CONNECTION_NAME_ANCHOR,
  connectionEditorDirty,
  connectionEditorIssues,
  connectionSaveSummary,
  connectionKeptSecrets,
  connectionSettingsSummary,
  connectionTestPlan,
  type ConnectionSectionId,
} from "./connectionEditor.logic";

/** The provider's connection list, where the editor returns to. */
const connectionsPath = (providerId: string) =>
  resolveRoute(integrationRoutes.routes.connections, { providerId });

/**
 * Create or edit one provider connection on its own page
 * (`/settings/integrations/provider/:providerId/new`, `.../:providerId/:connectionId`),
 * below the provider's connection list in the breadcrumbs. Name first, then
 * the provider's own settings form, then a test you can run before relying
 * on it.
 */
export const ConnectionEditorPage: React.FC = () => {
  const { providerId = "", connectionId } = useParams<{ providerId: string; connectionId: string }>();
  const mode: "create" | "edit" = connectionId ? "edit" : "create";
  const client = usePluginClient(IntegrationApi);

  const providersRead = client.listProviders.useGatedQuery({}, { keepOnError: true });
  const providers = readyData(providersRead);
  const provider = providers?.find((entry) => entry.qualifiedId === providerId);
  // `gcTime: 0`: the editor seeds its draft from this read once, so a cached
  // pre-save copy must never race that seed when the page is reopened.
  const connectionRead = client.getConnection.useGatedQuery(
    { id: connectionId ?? "" },
    { enabled: mode === "edit", gcTime: 0, keepOnError: true },
  );
  const connection = readyData(connectionRead);

  // The page's gate: the procedure this page saves with.
  const accessApi = useApi(accessApiRef);
  const createAccess = accessApi.useProcedureAccess(integrationContract.createConnection);
  const updateAccess = accessApi.useProcedureAccess(integrationContract.updateConnection);
  const gate = mode === "create" ? createAccess : updateAccess;

  // The breadcrumbs name the provider (Integrations / Jira / Prod Jira).
  useBreadcrumbLabel({ routeId: "integration.connections", label: provider?.displayName });
  useBreadcrumbLabel({ routeId: "integration.connectionEdit", label: connection?.name });

  const title = editorTitle({ kind: "connection", mode, name: connection?.name });
  const failedRead =
    providersRead.state === "error"
      ? providersRead
      : mode === "edit" && connectionRead.state === "error" && !isObjectMissing(connectionRead)
        ? connectionRead
        : undefined;
  if (failedRead?.state === "error") {
    return (
      <PageLayout maxWidth="full" title={title} allowed={gate.allowed} loading={gate.loading}>
        <QueryErrorState
          error={failedRead.error}
          resource={failedRead === providersRead ? "integration providers" : "connection"}
          onRetry={() => void failedRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (
    gate.loading ||
    providers === undefined ||
    (mode === "edit" && connection === undefined && !isObjectMissing(connectionRead))
  ) {
    return (
      <PageLayout maxWidth="full" title={title} loading allowed={gate.allowed}>
        <LoadingSkeleton kind="form" />
      </PageLayout>
    );
  }
  if (!provider) {
    return (
      <NotFound
        subject="provider"
        backTo={{ label: "integrations", to: resolveRoute(integrationRoutes.routes.list) }}
      />
    );
  }
  if (!provider.connectionSchema) {
    return (
      <PageLayout maxWidth="full" title={title} allowed={gate.allowed} loading={gate.loading}>
        <EmptyState
          title="No connection management"
          description="This provider does not support site-wide connections."
        />
      </PageLayout>
    );
  }
  if (mode === "edit" && connection?.providerId !== providerId) {
    return (
      <NotFound
        subject="connection"
        backTo={{ label: "connections", to: connectionsPath(providerId) }}
      />
    );
  }

  return (
    <ConnectionEditorForm
      mode={mode}
      provider={provider}
      schema={provider.connectionSchema}
      connection={connection}
      allowed={gate.allowed}
    />
  );
};

/** The editor itself, mounted once its data is ready (so it seeds once). */
const ConnectionEditorForm: React.FC<{
  mode: "create" | "edit";
  provider: IntegrationProviderInfo;
  /** The provider's connection form. */
  schema: JsonSchema;
  connection: ProviderConnectionRedacted | undefined;
  allowed: boolean;
}> = ({ mode, provider, schema, connection, allowed }) => {
  const navigate = useNavigate();
  const client = usePluginClient(IntegrationApi);
  const providerName = provider.displayName;

  // Edit: a blank input keeps a secret that is really stored (the connection
  // lists them: secrets are redacted from the preview). An optional secret that
  // was never saved is not kept, so it reads as empty. Create: blank required
  // secrets stay invalid.
  const keepExistingSecretFields = useMemo(
    () => connectionKeptSecrets({ mode, connection }),
    [mode, connection],
  );
  // The draft starts from the stored values (or empty) with the provider
  // form's defaults filled in, so an untouched page is not dirty.
  const [initial, setInitial] = useState(() => ({
    name: connection?.name ?? "",
    config: applySchemaDefaults({ schema, value: connection?.configPreview ?? {} }).value,
  }));
  const [name, setName] = useState(initial.name);
  const [config, setConfig] = useState<Record<string, unknown>>(initial.config);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [formError, setFormError] = useState<string>();
  const [formKey, setFormKey] = useState(0);
  const [testResult, setTestResult] = useState<ConnectionTestResult>();

  const sections = useMemo(
    () =>
      [
        { id: "connection", title: "Connection" },
        { id: "settings", title: `${providerName} settings` },
        { id: "test", title: "Test" },
      ] as const satisfies ReadonlyArray<{ id: ConnectionSectionId; title: string }>,
    [providerName],
  );
  useAjvReady(); // issues below validate with lazily loaded Ajv
  const stored = connection ? initial.config : undefined;
  const issues = connectionEditorIssues({ name, schema, value: config, stored, keepExistingSecretFields });
  const editor = useEditorSections<ConnectionSectionId>({ prefix: CONNECTION_EDITOR_PREFIX, sections, issues });

  const dirty = connectionEditorDirty({ initial, value: { name, config } });
  const configDirty = connectionEditorDirty({
    initial: { name: "", config: initial.config },
    value: { name: "", config },
  });
  const guard = useUnsavedChangesGuard({ dirty });

  const backToList = () => void navigate(connectionsPath(provider.qualifiedId));
  const onSaved = () => {
    guard.markSaved();
    backToList();
  };
  // Field issues of a rejected save go inline; anything else is the form message.
  const onFailed = (error: unknown) => {
    const { fieldErrors: mapped, message } = configSaveErrors({
      schema,
      error,
      fallback: "Saving the connection failed.",
    });
    setFieldErrors(mapped);
    setFormError(message);
  };
  const createMutation = client.createConnection.useGatedMutation({
    toast: { ok: doneText({ thing: "Connection", done: "created" }) },
    onSuccess: onSaved,
    onError: onFailed,
  });
  const updateMutation = client.updateConnection.useGatedMutation({
    toast: { ok: CHANGES_SAVED },
    onSuccess: onSaved,
    onError: onFailed,
  });
  const saving = createMutation.isPending || updateMutation.isPending;

  // Test: a draft (nothing saved) or, while a stored secret is kept, the saved connection.
  const testPlan = connectionTestPlan({ mode, value: config, keepExistingSecretFields, configDirty });
  const onTested = (result: ConnectionTestResult) => setTestResult(result);
  const onTestFailed = (error: unknown) =>
    setTestResult({ ok: false, message: userFacingErrorText({ error }) });
  const testDraft = client.testProviderConnection.useGatedMutation({ onSuccess: onTested, onError: onTestFailed });
  const testSaved = client.testConnection.useGatedMutation({
    ...(connection ? { gateInput: { id: connection.id } } : {}),
    onSuccess: onTested,
    onError: onTestFailed,
  });
  const testMutation = testPlan.kind === "draft" ? testDraft : testSaved;
  const settingsIssues = issues.filter((issue) => issue.section === "settings");
  const runTest = () => {
    setTestResult(undefined);
    if (testPlan.kind === "saved") {
      if (connection) testSaved.mutate({ id: connection.id });
      return;
    }
    if (settingsIssues.length > 0) {
      editor.jumpTo(settingsIssues[0]!.anchor);
      return;
    }
    const prepared = prepareConfigSubmit({ schema, value: config, stored, keepExistingSecretFields });
    if (prepared.ok) testDraft.mutate({ providerId: provider.qualifiedId, config: prepared.config });
  };

  const save = () => {
    setFormError(undefined);
    if (issues.length > 0) {
      editor.jumpTo(issues[0]!.anchor);
      return;
    }
    const prepared = prepareConfigSubmit({ schema, value: config, stored, keepExistingSecretFields });
    if (!prepared.ok) {
      setFieldErrors(prepared.errors);
      return;
    }
    setFieldErrors({});
    if (connection) {
      updateMutation.mutate({ id: connection.id, updates: { name: name.trim(), config: prepared.config } });
    } else {
      createMutation.mutate({ providerId: provider.qualifiedId, name: name.trim(), config: prepared.config });
    }
  };
  useSaveShortcut({ onSave: save, pending: saving, enabled: allowed });

  const leave = async () => {
    if (await guard.confirmDiscard()) backToList();
  };
  const discard = () => {
    setName(initial.name);
    setConfig(initial.config);
    setFieldErrors({});
    setFormError(undefined);
    setFormKey((key) => key + 1);
  };

  const status = presentConnectionStatus({ testResult });
  return (
    <PageLayout
      title={editorTitle({ kind: mode === "create" ? `${providerName} connection` : "connection", mode, name: connection?.name })}
      subtitle={
        mode === "create"
          ? `Credentials and base settings Checkstack uses to talk to ${providerName}.`
          : `Change how Checkstack talks to ${providerName}. What uses this connection picks up the change.`
      }
      maxWidth="full"
      allowed={allowed}
      loading={false}
    >
      <EditorBody index={editor.indexProps}>
        <EditorSection
          {...editor.sectionProps("connection")}
          description={`${provider.usedBy} show the connection by this name.`}
          summary={name.trim() || "No name yet"}
        >
          <div className="max-w-md space-y-2">
            <Label htmlFor={CONNECTION_NAME_ANCHOR}>Name</Label>
            <Input
              id={CONNECTION_NAME_ANCHOR}
              placeholder={`Production ${providerName}`}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Say where it points, so two connections are easy to tell apart (for example Production and Sandbox).
            </p>
          </div>
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("settings")}
          description={
            mode === "create"
              ? "Secrets are stored encrypted and never shown again."
              : "Secrets are stored encrypted and never shown again. Leave a stored one blank to keep it."
          }
          summary={connectionSettingsSummary({ schema, value: config, keepExistingSecretFields })}
        >
          <DynamicForm
            key={formKey}
            schema={schema}
            value={config}
            onValueChange={setConfig}
            onDefaultsFilled={(fill) => {
              setConfig(fill);
              setInitial((previous) => ({ ...previous, config: fill(previous.config) }));
            }}
            fieldErrors={fieldErrors}
            keepExistingSecretFields={keepExistingSecretFields}
            idPrefix={CONNECTION_FIELD_PREFIX}
          />
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("test")}
          description={
            testPlan.kind === "draft"
              ? `Try these settings against ${providerName} without saving them.`
              : `Try the saved connection against ${providerName}.`
          }
          summary={testResult ? status.label : "Not tested yet"}
        >
          <div className="flex flex-wrap items-center gap-3">
            {testMutation.allowed && (
              <Button variant="secondary" onClick={runTest} disabled={testMutation.isPending}>
                {testMutation.isPending ? (
                  <Spinner size="sm" className="mr-2" />
                ) : (
                  <Plug className="mr-2 h-4 w-4" aria-hidden />
                )}
                Test connection
              </Button>
            )}
            <StatusBadge size="sm" status={status.status} label={status.label} />
          </div>
          {testPlan.kind === "saved" && testPlan.stale && (
            <p className="text-xs text-muted-foreground">
              The test uses the saved settings, because a stored secret is never sent back to the browser. Save first
              to test your changes, or enter every secret again.
            </p>
          )}
          {testResult && !testResult.ok && testResult.message && (
            <ResultVerdictLine
              subject="Connection test"
              className="text-xs"
              result={simpleTestEnvelope({ success: false, message: testResult.message })}
            />
          )}
          {testResult?.ok && testResult.message && (
            <p className="text-xs text-muted-foreground">{testResult.message}</p>
          )}
        </EditorSection>

        <FormError>{formError}</FormError>

        <EditorSaveBar
          mode={mode}
          createLabel="Create connection"
          summary={[connectionSaveSummary({ mode, providerName, usedBy: provider.usedBy, name })]}
          issues={issues}
          dirty={dirty}
          pending={saving}
          onSave={save}
          onDiscard={discard}
          onCancel={() => void leave()}
          onJump={editor.jumpTo}
        />
      </EditorBody>
    </PageLayout>
  );
};
