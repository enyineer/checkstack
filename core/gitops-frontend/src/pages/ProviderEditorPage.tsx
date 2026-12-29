import React, { useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { accessApiRef, readyData, useApi, useBreadcrumbLabel, usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute, doneText, CHANGES_SAVED, editorTitle } from "@checkstack/common";
import { GitOpsApi, gitopsContract, gitopsRoutes, providerDisplayName, type ProviderTypeInfo } from "@checkstack/gitops-common";
import {
  NotFound,
  DynamicForm,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  type FieldErrorMap,
  type FieldProblem,
  FormError,
  PageLayout,
  QueryErrorState,
  applySchemaDefaults,
  mergeSectionValue,
  schemaSectionSummary,
  splitSchemaSections,
  useEditorSections,
  useAjvReady,
  useSaveShortcut,
  useUnsavedChangesGuard,
  OptionCard,
  OptionCardGroup,
} from "@checkstack/ui";
import { ProviderTypeIcon } from "../components/ProviderTypeIcon";
import {
  PROVIDER_EDITOR_PREFIX,
  PROVIDER_FIELD_PREFIX,
  PROVIDER_SOURCE_SECTION,
  PROVIDER_TYPE_ANCHOR,
  prepareProviderConfig,
  providerEditorDirty,
  providerEditorIssues,
  providerInitialConfig,
  providerKeptSecrets,
  providerSaveErrors,
  providerSaveSummary,
  withReportedProblems,
  type EditableProvider,
} from "../components/providerEditor.logic";

/** Where the editor returns to: Settings > GitOps > Providers. */
const providersPath = () => resolveRoute(gitopsRoutes.routes.section, { section: "providers" });

/**
 * Add or edit a repository provider on its own page
 * (`/settings/gitops/provider/new`, `/settings/gitops/provider/:providerId`).
 * The page reads top to bottom in the order you decide: where the files come
 * from (the provider type), then the type's own form sections (for a Git host:
 * Repository, Access, Sync), each its own card with a one-line summary. The
 * provider types and their fields come from the server (`listProviderTypes`),
 * so the editor, the API and the AI tools validate the same way.
 */
export const ProviderEditorPage: React.FC = () => {
  const { providerId } = useParams<{ providerId: string }>();
  const mode: "create" | "edit" = providerId ? "edit" : "create";
  const client = usePluginClient(GitOpsApi);

  const typesRead = client.listProviderTypes.useGatedQuery({}, { keepOnError: true });
  const types = readyData(typesRead);
  // `gcTime: 0`: the editor seeds its draft from this read once, so a cached
  // pre-save copy must never race that seed when the page is reopened.
  const providersRead = client.listProviders.useGatedQuery({}, { enabled: mode === "edit", gcTime: 0, keepOnError: true });
  const providers = readyData(providersRead);
  const provider: EditableProvider | undefined = providers?.find((entry) => entry.id === providerId);
  useBreadcrumbLabel({
    routeId: gitopsRoutes.routes.providerEdit.id,
    label: provider && providerDisplayName(provider).name,
  });
  // The page's gate: the procedure this page saves with.
  const accessApi = useApi(accessApiRef);
  const createAccess = accessApi.useProcedureAccess(gitopsContract.createProvider);
  const updateAccess = accessApi.useProcedureAccess(gitopsContract.updateProvider);
  const gate = mode === "create" ? createAccess : updateAccess;
  const title = editorTitle({ kind: "provider", mode, name: provider && providerDisplayName(provider).name });

  // --- Loading / error / not found --------------------------------------------------
  const failedRead =
    typesRead.state === "error" ? typesRead : mode === "edit" && providersRead.state === "error" ? providersRead : undefined;
  if (failedRead?.state === "error") {
    return (
      <PageLayout maxWidth="full" title={title} allowed={gate.allowed} loading={gate.loading}>
        <QueryErrorState
          error={failedRead.error}
          resource={failedRead === typesRead ? "provider types" : "provider"}
          onRetry={() => void failedRead.refetch()}
        />
      </PageLayout>
    );
  }
  const loading =
    gate.loading || types === undefined || (mode === "edit" && providers === undefined && providersRead.state !== "denied");
  if (loading || types === undefined) {
    return (
      <PageLayout maxWidth="full" title={title} loading loadingKind="form" allowed={gate.allowed}>
        {null}
      </PageLayout>
    );
  }
  if (mode === "edit" && !provider) {
    return (
      <NotFound
        subject="provider"
        backTo={{ label: "providers", to: providersPath() }}
      />
    );
  }

  return <ProviderEditorForm mode={mode} types={types} provider={provider} allowed={gate.allowed} />;
};

/** The editor itself, mounted once its data is ready (so it seeds once). */
const ProviderEditorForm: React.FC<{
  mode: "create" | "edit";
  types: readonly ProviderTypeInfo[];
  provider: EditableProvider | undefined;
  allowed: boolean;
}> = ({ mode, types, provider, allowed }) => {
  const navigate = useNavigate();
  const client = usePluginClient(GitOpsApi);

  // The person chooses where the files are; nothing is chosen for them, unless
  // the link they followed names a type (`?type=`).
  const [search] = useSearchParams();
  const wanted = search.get("type");
  const [typeId, setTypeId] = useState<string | undefined>(
    () => provider?.type ?? types.find((type) => type.id === wanted)?.id,
  );
  // The issues below come from the form validator, which loads on its own.
  useAjvReady();
  // The draft starts from the stored provider (or empty) with the type's
  // defaults filled in, so an untouched page is not dirty.
  const [initial, setInitial] = useState<Record<string, unknown>>(() => {
    const startSchema = types.find((type) => type.id === typeId)?.configSchema;
    const seeded = providerInitialConfig({ provider });
    return startSchema ? applySchemaDefaults({ schema: startSchema, value: seeded }).value : seeded;
  });
  const [config, setConfig] = useState<Record<string, unknown>>(initial);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [formError, setFormError] = useState<string>();
  // Remount the section forms on a type change or a discard, so defaults re-seed.
  const [formKey, setFormKey] = useState(0);

  const activeType = types.find((type) => type.id === typeId);
  const schema = activeType?.configSchema;
  const formSections = useMemo(() => (schema ? splitSchemaSections({ schema }) : []), [schema]);
  const keepExistingSecretFields = useMemo(() => providerKeptSecrets({ provider }), [provider]);

  const sectionDefs = useMemo(
    () => [
      { id: PROVIDER_SOURCE_SECTION, title: "Provider type" },
      ...formSections.map((section) => ({ id: section.id, title: section.title })),
    ],
    [formSections],
  );
  const [reported, setReported] = useState<Record<string, readonly FieldProblem[]>>({});
  const issues = withReportedProblems({
    issues: providerEditorIssues({
      typeId: activeType?.id,
      sections: formSections,
      value: config,
      keepExistingSecretFields,
    }),
    sections: formSections,
    reported,
  });
  const editor = useEditorSections<string>({ prefix: PROVIDER_EDITOR_PREFIX, sections: sectionDefs, issues });

  // A nested field's error is anchored on its own input; land on the deepest
  // field that is on the page (an ancestor when the nested one does not
  // render), after opening the issue's section.

  const dirty = providerEditorDirty({ initial, value: config });
  const guard = useUnsavedChangesGuard({ dirty });

  const onSaved = () => {
    guard.markSaved();
    void navigate(providersPath());
  };
  const onFailed = (error: unknown) => {
    if (!schema) return;
    const { fieldErrors: mapped, message } = providerSaveErrors({ schema, error });
    setFieldErrors(mapped);
    setFormError(message);
  };
  const createMutation = client.createProvider.useGatedMutation({
    toast: { ok: doneText({ thing: "Provider", done: "created" }) },
    onSuccess: onSaved,
    onError: onFailed,
  });
  const updateMutation = client.updateProvider.useGatedMutation({
    toast: { ok: CHANGES_SAVED },
    onSuccess: onSaved,
    onError: onFailed,
  });
  const saving = createMutation.isPending || updateMutation.isPending;

  const save = () => {
    setFormError(undefined);
    if (issues.length > 0) {
      editor.jumpTo(issues[0]!.anchor);
      return;
    }
    if (!schema || !activeType) return;
    const prepared = prepareProviderConfig({ schema, value: config, keepExistingSecretFields });
    if (!prepared.ok) {
      setFieldErrors(prepared.errors);
      return;
    }
    setFieldErrors({});
    if (provider) updateMutation.mutate({ id: provider.id, config: prepared.config });
    else createMutation.mutate({ type: activeType.id, config: prepared.config });
  };
  useSaveShortcut({ onSave: save, pending: saving, enabled: allowed });

  const leave = async () => {
    if (await guard.confirmDiscard()) void navigate(providersPath());
  };
  const discard = () => {
    setConfig(initial);
    setFieldErrors({});
    setFormError(undefined);
    setFormKey((key) => key + 1);
  };
  const pickType = (next: string) => {
    if (next === typeId) return;
    const nextSchema = types.find((type) => type.id === next)?.configSchema;
    // A different host has different fields: start its form fresh.
    const fresh = nextSchema ? applySchemaDefaults({ schema: nextSchema, value: {} }).value : {};
    setTypeId(next);
    setReported({});
    setConfig(fresh);
    setInitial(fresh);
    setFieldErrors({});
    setFormKey((key) => key + 1);
    // The new type's sections start open, like the first type's did.
    for (const section of nextSchema ? splitSchemaSections({ schema: nextSchema }) : []) {
      editor.setExpanded(section.id, true);
    }
  };

  const title = editorTitle({ kind: "provider", mode, name: provider && providerDisplayName(provider).name });
  const subtitle =
    mode === "create"
      ? "Choose where your files or components are, and Checkstack keeps what they describe up to date."
      : "Change where this provider reads from, how it signs in and how often it syncs.";

  return (
    <PageLayout title={title} subtitle={subtitle} maxWidth="full" allowed={allowed} loading={false}>
      <EditorBody index={editor.indexProps}>
        <EditorSection
          {...editor.sectionProps(PROVIDER_SOURCE_SECTION)}
          description={
            mode === "create"
              ? "Where Checkstack reads from. Each type has its own settings below."
              : "The host this provider reads from. It cannot change; add a new provider for another host."
          }
          summary={activeType?.label ?? "Not chosen yet"}
        >
          <div id={PROVIDER_TYPE_ANCHOR}>
            <OptionCardGroup
              ariaLabel="Provider type"
              columns={3}
              value={typeId ?? null}
              onValueChange={pickType}
            >
              {types.map((type) => (
                <OptionCard
                  key={type.id}
                  value={type.id}
                  title={type.label}
                  description={type.description || undefined}
                  icon={<ProviderTypeIcon icon={type.icon} className="mt-0.5" />}
                  disabled={mode === "edit" && type.id !== typeId}
                />
              ))}
            </OptionCardGroup>
          </div>
          {types.length === 0 && (
            <p className="text-sm text-muted-foreground">No provider types are installed.</p>
          )}
        </EditorSection>

        {formSections.map((section) => (
          <EditorSection
            key={section.id}
            {...editor.sectionProps(section.id)}
            {...(section.description ? { description: section.description } : {})}
            summary={schemaSectionSummary({ section, value: config, keptSecrets: keepExistingSecretFields })}
          >
            <DynamicForm
              key={`${typeId}-${section.id}-${formKey}`}
              schema={section.schema}
              value={config}
              onValueChange={(next) =>
                setConfig((previous) => mergeSectionValue({ previous, next, keys: section.keys }))
              }
              onDefaultsFilled={(fill) => {
                setConfig(fill);
                setInitial(fill);
              }}
              fieldErrors={fieldErrors}
              onProblemsChange={(problems) =>
                setReported((current) => ({ ...current, [section.id]: problems }))
              }
              keepExistingSecretFields={keepExistingSecretFields}
              idPrefix={PROVIDER_FIELD_PREFIX}
            />
          </EditorSection>
        ))}

        <FormError>{formError}</FormError>

        <EditorSaveBar
          mode={mode}
          createLabel="Create provider"
          summary={[providerSaveSummary({ mode, typeLabel: activeType?.label, value: config })]}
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
