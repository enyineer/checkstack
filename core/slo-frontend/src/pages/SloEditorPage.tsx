import { describeMeasures, sloIdentity } from "../components/sloDisplay.logic";
import { useCheckNames } from "../useCheckNames";
import React, { useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import {
  isRefusal,
  readyData,
  useBreadcrumbLabel,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  userFacingErrorText,
  readSystemFilter,
  resolveRoute,
  systemFilterHref,
  doneText,
  CHANGES_SAVED,
  editorTitle,
  owningTeamSummary,
} from "@checkstack/common";
import { sloObjectiveFormSchema, sloRoutes } from "@checkstack/slo-common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import { GitOpsLockBanner, useProvenanceLock } from "@checkstack/gitops-frontend";
import {
  NotFound,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  FactList,
  FormError,
  Panel,
  HIDDEN_SYSTEM_LABEL,
  PageLayout,
  QueryErrorState,
  SchemaForm,
  useEditorForm,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
} from "@checkstack/ui";
import { SloApi } from "../api";
import {
  SLO_FIELD_PREFIX,
  sloBudgetForm,
  sloBudgetSummary,
  sloEditorInitialValue,
  sloEditorIsDirty,
  sloEditorIssues,
  sloEditorSections,
  sloFieldErrors,
  sloScopeForm,
  sloScopeSummary,
  sloTargetForm,
  sloTargetSummary,
} from "../components/sloEditor.logic";

/** Swallow a SchemaForm submit: the page saves through its one save bar. */
const noSubmit = () => {};

/**
 * The full-page SLO editor (`/slos/new`, `/slos/:sloId/edit`). One scrolling
 * page in the order a person decides: what to measure, the target (with the
 * downtime it allows), which downtime counts and, for a
 * new SLO, who owns it. The fields, bounds and validation all come from
 * `sloObjectiveForm` in `@checkstack/slo-common` (the same declaration the
 * API, the AI propose tool and the `SLO` GitOps kind use). `?system=<id>`
 * preselects the system of a new SLO.
 */
const SloEditorPageContent: React.FC = () => {
  const checkNames = useCheckNames();
  const { sloId } = useParams<{ sloId: string }>();
  const mode: "create" | "edit" = sloId ? "edit" : "create";
  const [searchParams] = useSearchParams();
  const initialSystemId = readSystemFilter({ searchParams });
  const navigate = useNavigate();
  const sloClient = usePluginClient(SloApi);
  const catalogClient = usePluginClient(CatalogApi);

  const createMutation = sloClient.createObjective.useGatedMutation({
    toast: { ok: doneText({ thing: "SLO", done: "created" }) },
  });
  const updateMutation = sloClient.updateObjective.useGatedMutation({
    toast: { ok: CHANGES_SAVED },
    gateInput: { id: sloId ?? "" },
  });
  const gate = mode === "create" ? createMutation : updateMutation;
  // An SLO from a Git repository is changed there; the backend refuses a save.
  const lock = useProvenanceLock({ kind: "SLO", entityId: sloId });

  // Seeded once: a later `?system=` change does not reset the draft.
  const [initial] = useState(() => sloEditorInitialValue({ initialSystemId }));
  const editor = useEditorForm({
    useLoader: (options) =>
      sloClient.getObjective.useGatedQuery(
        { id: sloId ?? "" },
        { ...options, enabled: mode === "edit" },
      ),
    key: (data) => data.objective.id,
    toForm: (data) => sloEditorInitialValue({ objective: data.objective }),
    initial,
    isEqual: (a, b) => !sloEditorIsDirty({ value: a, initialValue: b }),
  });
  const value = editor.form;
  const objective = editor.data?.objective;

  const [ownerTeamId, setOwnerTeamId] = useState<string | null>(null);
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);

  const sections = useMemo(() => sloEditorSections({ mode }), [mode]);
  const problems = sloEditorIssues({ mode, value });
  const editorSections = useEditorSections({
    prefix: SLO_FIELD_PREFIX,
    sections,
    issues: problems,
  });
  const fieldErrors = attempted ? sloFieldErrors({ problems }) : undefined;

  const guard = useUnsavedChangesGuard({ dirty: editor.dirty || ownerTeamId !== null });

  // Names for the summaries; a denied or failed read only loses the label.
  const systemsData = readyData(catalogClient.listSystems.useGatedQuery({}));
  const scopeSystemId =
    mode === "edit" ? objective?.systemId : (value.systemId as string | undefined);
  const systemName = scopeSystemId
    ? (systemsData?.systems.find((system) => system.id === scopeSystemId)?.name ??
      HIDDEN_SYSTEM_LABEL)
    : undefined;
  const identity =
    objective &&
    sloIdentity({
      systemName: systemName ?? HIDDEN_SYSTEM_LABEL,
      measures: describeMeasures({
        healthCheckConfigurationId: objective.healthCheckConfigurationId,
        checkName: checkNames.get(objective.healthCheckConfigurationId ?? ""),
      }),
      target: objective.target,
      windowDays: objective.windowDays,
    });
  useBreadcrumbLabel({ routeId: sloRoutes.routes.detail.id, label: identity });
  const hasHealthCheck =
    mode === "edit"
      ? !!objective?.healthCheckConfigurationId
      : typeof value.healthCheckConfigurationId === "string" &&
        value.healthCheckConfigurationId !== "";

  const listHref = initialSystemId
    ? systemFilterHref({ route: sloRoutes.routes.overview, systemId: initialSystemId })
    : resolveRoute(sloRoutes.routes.overview);
  const backHref = sloId ? resolveRoute(sloRoutes.routes.detail, { sloId }) : listHref;

  const save = async () => {
    setAttempted(true);
    const first = problems[0];
    if (first) {
      editorSections.jumpTo(first.anchor);
      return;
    }
    setSubmitError(null);
    setOwnerTeamError(null);
    setSaving(true);
    try {
      if (mode === "create") {
        const created = await createMutation.mutateAsync({
          ...sloObjectiveFormSchema.parse(value),
          teamId: ownerTeamId ?? undefined,
        });
        guard.markSaved();
        void navigate(resolveRoute(sloRoutes.routes.detail, { sloId: created.id }));
      } else if (sloId) {
        await updateMutation.mutateAsync({
          id: sloId,
          ...sloObjectiveFormSchema
            .omit({ systemId: true, healthCheckConfigurationId: true })
            .parse(value),
        });
        editor.markSaved();
        guard.markSaved();
        void navigate(backHref);
      }
    } catch (error) {
      const teamError = teamCreateErrorMessage(error);
      if (teamError) {
        setOwnerTeamError(teamError);
        editorSections.jumpTo(editorSections.anchorOf("ownership"));
      } else {
        setSubmitError(userFacingErrorText({ error, fallback: mode === "create" ? "Could not create the SLO" : "Could not save the SLO" }));
      }
    } finally {
      setSaving(false);
    }
  };
  useSaveShortcut({
    onSave: () => void save(),
    pending: saving,
    enabled: gate.allowed && !lock.isLocked,
  });

  const title = editorTitle({ kind: "SLO", mode, name: identity });
  const subtitle =
    mode === "create"
      ? "Set how often a system must be up. Checkstack shows how much downtime is left."
      : systemName
        ? `For ${systemName}`
        : undefined;

  const notFound = (
    <NotFound
      subject="SLO"
      backTo={{ label: "SLOs", to: resolveRoute(sloRoutes.routes.overview) }}
    />
  );
  if (mode === "edit" && (editor.isLoading || gate.accessLoading || lock.isLoading)) {
    return (
      <PageLayout title={title} loading>
        <div />
      </PageLayout>
    );
  }
  if (mode === "edit" && editor.isError && isRefusal(editor.error)) return notFound;
  if (mode === "edit" && editor.isError) {
    return (
      <PageLayout title={title}>
        <QueryErrorState error={editor.error} onRetry={editor.refetch} resource="SLO" />
      </PageLayout>
    );
  }
  if (mode === "edit" && !objective) {
    return notFound;
  }

  const formProps = {
    idPrefix: SLO_FIELD_PREFIX,
    value,
    onValueChange: (next: Record<string, unknown>) => editor.setForm(next),
    onSubmit: noSubmit,
    saveBar: "none" as const,
    ...(fieldErrors ? { serverErrors: fieldErrors } : {}),
  };
  const targetSummary = sloTargetSummary({ value });
  const scopeSummary = sloScopeSummary({ systemName, hasHealthCheck });

  return (
    <PageLayout
      title={title}
      subtitle={subtitle}
      maxWidth="full"
      loading={gate.accessLoading}
      loadingKind="form"
      allowed={gate.allowed}
    >
      <EditorBody index={editorSections.indexProps}>
        {lock.isLocked && lock.provenance && (
          <GitOpsLockBanner provenance={lock.provenance} />
        )}
        <FormError>{submitError}</FormError>
        <fieldset disabled={lock.isLocked} className="contents">
          <EditorSection
            {...editorSections.sectionProps("scope")}
            summary={scopeSummary}
            description={
              mode === "create"
                ? "The whole system, or one of its health checks. You cannot change this later."
                : "Fixed when the SLO was created."
            }
          >
            {mode === "create" ? (
              <SchemaForm form={sloScopeForm} {...formProps} />
            ) : (
              <FactList
                layout="stacked"
                columns={2}
                facts={[
                  { label: "System", value: systemName ?? HIDDEN_SYSTEM_LABEL },
                  {
                    label: "Measures",
                    value: describeMeasures({
                      healthCheckConfigurationId:
                        editor.data?.objective.healthCheckConfigurationId ??
                        null,
                      checkName:
                        editor.data?.status.healthCheckConfigurationName ??
                        checkNames.get(
                          editor.data?.objective.healthCheckConfigurationId ??
                            "",
                        ),
                    }),
                  },
                ]}
              />

            )}
          </EditorSection>
          <EditorSection
            {...editorSections.sectionProps("objective")}
            summary={targetSummary}
            description="How often it must be up, and over which period."
          >
            <SchemaForm form={sloTargetForm} {...formProps} />
            <Panel surface="inset" className="text-sm text-muted-foreground" aria-live="polite">
              {targetSummary}.
            </Panel>
          </EditorSection>
          <EditorSection
            {...editorSections.sectionProps("budget")}
            summary={sloBudgetSummary({ value })}
            description="Which downtime counts, and when the page of the SLO shows a warning."
          >
            <SchemaForm form={sloBudgetForm} {...formProps} />
          </EditorSection>
          {mode === "create" && (
            <EditorSection
              {...editorSections.sectionProps("ownership")}
              summary={ownerTeamId ? owningTeamSummary({ teamId: ownerTeamId }) : "Follows its system"}
              description="An SLO follows its system: the teams that manage the system manage the SLO. Pick a team only to give it an owner of its own."
            >
              <TeamOwnershipPicker
                value={ownerTeamId}
                onChange={(id) => {
                  setOwnerTeamId(id);
                  setOwnerTeamError(null);
                }}
                allowGlobal
                error={ownerTeamError}
              />
            </EditorSection>
          )}
        </fieldset>
        {!lock.isLocked && (
          <EditorSaveBar
            mode={mode}
            createLabel="Create SLO"
            summary={[`${targetSummary}.`, `Measures ${scopeSummary}.`]}
            issues={problems}
            dirty={editor.dirty}
            pending={saving}
            onSave={() => void save()}
            onDiscard={mode === "edit" ? editor.reset : undefined}
            onCancel={() => void navigate(backHref)}
            onJump={editorSections.jumpTo}
          />
        )}
      </EditorBody>
    </PageLayout>
  );
};

export const SloEditorPage = wrapInSuspense(SloEditorPageContent);
