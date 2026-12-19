import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { accessApiRef, readyData, useApi, usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { GitOpsApi, gitopsContract, gitopsRoutes, providerDisplayName, type ProviderTypeInfo } from "@checkstack/gitops-common";
import {
  DynamicForm,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  type FieldErrorMap,
  FormError,
  LoadingSpinner,
  PageLayout,
  QueryErrorState,
  applySchemaDefaults,
  cn,
  mergeSectionValue,
  resolveSchemaAnchor,
  schemaSectionSummary,
  splitSchemaSections,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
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

  const typesRead = client.listProviderTypes.useGatedQuery({});
  const types = readyData(typesRead);
  // `gcTime: 0`: the editor seeds its draft from this read once, so a cached
  // pre-save copy must never race that seed when the page is reopened.
  const providersRead = client.listProviders.useGatedQuery({}, { enabled: mode === "edit", gcTime: 0 });
  const providers = readyData(providersRead);
  const provider: EditableProvider | undefined = providers?.find((entry) => entry.id === providerId);
  // The page's gate: the procedure this page saves with.
  const accessApi = useApi(accessApiRef);
  const createAccess = accessApi.useProcedureAccess(gitopsContract.createProvider);
  const updateAccess = accessApi.useProcedureAccess(gitopsContract.updateProvider);
  const gate = mode === "create" ? createAccess : updateAccess;
  const title = mode === "create" ? "Add provider" : "Edit provider";

  // --- Loading / error / not found --------------------------------------------------
  const failedRead =
    typesRead.state === "error" ? typesRead : mode === "edit" && providersRead.state === "error" ? providersRead : undefined;
  if (failedRead?.state === "error") {
    return (
      <PageLayout title={title} allowed={gate.allowed}>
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
      <PageLayout title={title} loading allowed={gate.allowed}>
        <LoadingSpinner />
      </PageLayout>
    );
  }
  if (mode === "edit" && !provider) {
    return (
      <PageLayout title="Provider not found" subtitle="The requested provider could not be found." allowed={gate.allowed}>
        <p className="py-12 text-center text-muted-foreground">It may have been deleted.</p>
      </PageLayout>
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

  const [typeId, setTypeId] = useState<string | undefined>(() => provider?.type ?? types[0]?.id);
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
  const issues = providerEditorIssues({
    typeId: activeType?.id,
    sections: formSections,
    value: config,
    keepExistingSecretFields,
  });
  const editor = useEditorSections<string>({ prefix: PROVIDER_EDITOR_PREFIX, sections: sectionDefs, issues });

  // A nested field's error is anchored on its own input; land on the deepest
  // field that is on the page (an ancestor when the nested one does not
  // render), after opening the issue's section.
  const jumpToIssue = (anchor: string) => {
    const issue = issues.find((entry) => entry.anchor === anchor);
    if (!issue) {
      editor.jumpTo(anchor);
      return;
    }
    editor.setExpanded(issue.section, true);
    editor.jumpTo(
      resolveSchemaAnchor({ idPrefix: PROVIDER_FIELD_PREFIX, anchor, exists: (id) => document.querySelector(`#${CSS.escape(id)}`) !== null }),
    );
  };

  const dirty = providerEditorDirty({ initial, value: config });
  const guard = useUnsavedChangesGuard({
    dirty,
    prompt: {
      title: "Discard unsaved changes?",
      description: "You have unsaved changes to this provider. Leaving now discards them.",
      confirmLabel: "Discard changes",
    },
  });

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
    toast: { ok: "Provider added" },
    onSuccess: onSaved,
    onError: onFailed,
  });
  const updateMutation = client.updateProvider.useGatedMutation({
    toast: { ok: "Provider updated" },
    onSuccess: onSaved,
    onError: onFailed,
  });
  const saving = createMutation.isPending || updateMutation.isPending;

  const save = () => {
    setFormError(undefined);
    if (issues.length > 0) {
      jumpToIssue(issues[0]!.anchor);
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
  useSaveShortcut({ onSave: save, enabled: allowed });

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
    setConfig(fresh);
    setInitial(fresh);
    setFieldErrors({});
    setFormKey((key) => key + 1);
    // The new type's sections start open, like the first type's did.
    for (const section of nextSchema ? splitSchemaSections({ schema: nextSchema }) : []) {
      editor.setExpanded(section.id, true);
    }
  };

  const title = mode === "create" ? "Add provider" : (provider === undefined ? "Edit provider" : providerDisplayName(provider).name);
  const subtitle =
    mode === "create"
      ? "Connect a repository that Checkstack syncs GitOps files from."
      : "Change where this provider reads from, how it signs in and how often it syncs.";

  return (
    <PageLayout title={title} subtitle={subtitle} maxWidth="full" allowed={allowed}>
      <EditorBody index={editor.indexProps}>
        <EditorSection
          {...editor.sectionProps(PROVIDER_SOURCE_SECTION)}
          description={
            mode === "create"
              ? "Where your GitOps files live. Each host has its own settings below."
              : "The host this provider reads from. It cannot change; add a new provider for another host."
          }
          summary={activeType?.label ?? "Not chosen yet"}
        >
          <div
            id={PROVIDER_TYPE_ANCHOR}
            role="radiogroup"
            aria-label="Provider type"
            className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3"
          >
            {types.map((type) => {
              const selected = type.id === typeId;
              const locked = mode === "edit" && !selected;
              return (
                <button
                  key={type.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={locked}
                  onClick={() => pickType(type.id)}
                  className={cn(
                    "flex items-start gap-3 rounded-md border bg-card p-3 text-left text-sm",
                    selected ? "border-primary" : "border-border hover:bg-hover",
                    locked && "cursor-not-allowed opacity-50 hover:bg-card",
                  )}
                >
                  <ProviderTypeIcon icon={type.icon} className="mt-0.5" />
                  <span className="min-w-0">
                    <span className="block font-medium">{type.label}</span>
                    {type.description && (
                      <span className="mt-0.5 block text-xs text-muted-foreground">{type.description}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          {types.length === 0 && (
            <p className="text-sm text-muted-foreground">No provider types are installed on this instance.</p>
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
              onChange={(next) =>
                setConfig((previous) => mergeSectionValue({ previous, next, keys: section.keys }))
              }
              showInlineErrors
              fieldErrors={fieldErrors}
              keepExistingSecretFields={keepExistingSecretFields}
              idPrefix={PROVIDER_FIELD_PREFIX}
            />
          </EditorSection>
        ))}

        <FormError>{formError}</FormError>

        <EditorSaveBar
          mode={mode}
          createLabel="Add provider"
          summary={[providerSaveSummary({ mode, typeLabel: activeType?.label, value: config })]}
          issues={issues}
          dirty={dirty}
          saving={saving}
          onSave={save}
          onDiscard={discard}
          onCancel={() => void leave()}
          onJump={jumpToIssue}
        />
      </EditorBody>
    </PageLayout>
  );
};
