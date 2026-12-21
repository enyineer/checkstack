import React, { useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import {
  AccessDenied,
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  NotFound,
  PageLayout,
  QueryErrorState,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
  type EditorSaveResult,
} from "@checkstack/ui";
import { Copy } from "lucide-react";
import {
  accessApiRef,
  readyData,
  useApi,
  useBreadcrumbLabel,
  usePluginClient,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  AccessRequestHint,
  TeamAccessEditor,
  TeamOwnershipPicker,
} from "@checkstack/auth-frontend";
import { GitOpsLockBanner, useProvenanceLock } from "@checkstack/gitops-frontend";
import {
  CATALOG_CLONE_FROM_PARAM,
  CatalogApi,
  catalogAccess,
  catalogResourceTypes,
  catalogRoutes,
  type Environment,
} from "@checkstack/catalog-common";
import { CatalogBasicsFields } from "../components/CatalogBasicsFields";
import { CustomFieldsEditor } from "../components/CustomFieldsEditor";
import { CLONE_SCOPE_NOTE } from "../components/catalog-clone.logic";
import { catalogSaveError } from "../components/catalog-editor.logic";
import {
  catalogDraftIssues,
  catalogDraftPayload,
  catalogFieldAnchors,
  customFieldsSummary,
  saveSummaryLine,
  draftFromSource,
  EMPTY_CATALOG_DRAFT,
  isDraftDirty,
  type CatalogDraft,
  type CatalogEditorMode,
} from "../components/catalog-editor-page.logic";

type SectionId = "basics" | "fields" | "ownership" | "access";
const SECTION_TITLES: Record<SectionId, string> = {
  basics: "Basics",
  fields: "Custom fields",
  ownership: "Ownership",
  access: "Team access",
};
// Create shows who will own the new environment; edit manages the teams
// that already have access (the owner is one of them).
const CREATE_SECTIONS = (["basics", "fields", "ownership"] as const).map((id) => ({
  id,
  title: SECTION_TITLES[id],
}));
const EDIT_SECTIONS = (["basics", "fields", "access"] as const).map((id) => ({
  id,
  title: SECTION_TITLES[id],
}));

const ANCHORS = catalogFieldAnchors({ prefix: "environment" });
const OWNER_ANCHOR = "environment-owner";
const LIST_HREF = resolveRoute(catalogRoutes.routes.environments);

/**
 * The full-page environment editor. `/systems/environments/new` creates one
 * (`?cloneFrom=<id>` seeds it from an existing environment);
 * `/systems/environments/:environmentId` edits one. Environments have no
 * detail page, so the edit page is also where team access is managed. Save
 * returns to the Environments list.
 */
export const EnvironmentEditorPage: React.FC = () => {
  const { environmentId } = useParams<{ environmentId?: string }>();
  const [searchParams] = useSearchParams();
  const cloneFrom = environmentId
    ? undefined
    : (searchParams.get(CATALOG_CLONE_FROM_PARAM) ?? undefined);
  const mode: CatalogEditorMode = environmentId ? "edit" : cloneFrom ? "clone" : "create";
  const sourceId = environmentId ?? cloneFrom;
  const client = usePluginClient(CatalogApi);
  // Seeds the form once: never served stale from cache (gcTime 0).
  const sourceRead = client.getEnvironment.useGatedQuery(
    { environmentId: sourceId ?? "" },
    { enabled: !!sourceId, gcTime: 0 },
  );
  const source = readyData(sourceRead) ?? undefined;
  useBreadcrumbLabel({
    routeId: catalogRoutes.routes.editEnvironment.id,
    label: mode === "edit" ? source?.name : undefined,
  });
  const title =
    mode === "edit" ? "Edit environment" : mode === "clone" ? "Clone environment" : "New environment";

  if (!sourceId) return <EnvironmentForm key="new" mode="create" />;
  if (sourceRead.state === "error") {
    return (
      <PageLayout title={title}>
        <QueryErrorState
          error={sourceRead.error}
          resource="the environment"
          onRetry={() => void sourceRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (sourceRead.state === "denied") {
    return (
      <PageLayout title={title}>
        <AccessDenied
          message="You do not have access to this environment."
          hint={
            sourceId ? (
              <AccessRequestHint
                resourceType={catalogResourceTypes.environment}
                resourceId={sourceId}
              />
            ) : undefined
          }
        />
      </PageLayout>
    );
  }
  if (sourceRead.state === "ready" && !source) {
    return (
      <PageLayout title="Environment not found">
        <NotFound subject="Environment" message="This environment doesn't exist or has been removed." />
      </PageLayout>
    );
  }
  if (!source) {
    return (
      <PageLayout title={title} loading>
        {null}
      </PageLayout>
    );
  }
  return <EnvironmentForm key={`${mode}:${source.id}`} mode={mode} source={source} />;
};

const EnvironmentForm: React.FC<{
  mode: CatalogEditorMode;
  /** The environment being edited, or the one a clone is seeded from. */
  source?: Environment;
}> = ({ mode, source }) => {
  const navigate = useNavigate();
  const client = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const editing = mode === "edit" && source !== undefined;
  const baseline = source ? draftFromSource({ source, mode }) : EMPTY_CATALOG_DRAFT;

  const [draft, setDraft] = useState<CatalogDraft>(baseline);
  const [savedBaseline, setSavedBaseline] = useState<CatalogDraft>(baseline);
  const [ownerTeamId, setOwnerTeamId] = useState<string | null>(null);
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [results, setResults] = useState<EditorSaveResult[]>([]);

  // Global manage holders may create a team-less (global) environment;
  // team-scoped creators must pick an owning team.
  const { allowed: allowGlobal } = accessApi.useAccess(catalogAccess.environment.manage);
  const createEnvironment = client.createEnvironment.useGatedMutation({
    toast: { ok: "Environment created" },
  });
  const updateEnvironment = client.updateEnvironment.useGatedMutation({
    toast: { ok: "Environment updated" },
    gateInput: { environmentId: source?.id },
  });
  const gate = editing ? updateEnvironment : createEnvironment;
  const saving = createEnvironment.isPending || updateEnvironment.isPending;

  // A GitOps-managed environment is edited through its source repo; the
  // backend refuses the update, so the page is read-only with the banner.
  const lock = useProvenanceLock({
    kind: "Environment",
    entityId: editing ? source.id : undefined,
  });
  const locked = editing && lock.isLocked;

  const issues = catalogDraftIssues<SectionId>({
    draft,
    anchors: ANCHORS,
    sections: { name: "basics", fields: "fields" },
  });
  const editor = useEditorSections<SectionId>({
    prefix: "environment",
    sections: editing ? EDIT_SECTIONS : CREATE_SECTIONS,
    issues,
  });
  const dirty = editing
    ? isDraftDirty({ draft, baseline: savedBaseline })
    : isDraftDirty({ draft, baseline: EMPTY_CATALOG_DRAFT }) || ownerTeamId !== null || mode === "clone";
  const guard = useUnsavedChangesGuard({
    dirty: dirty && !saving,
    prompt: {
      title: "Discard unsaved changes?",
      description: "You have unsaved changes to this environment. Leaving now discards them.",
      confirmLabel: "Discard changes",
    },
  });

  const patch = (next: Partial<CatalogDraft>) =>
    setDraft((current) => ({ ...current, ...next }));

  const save = async () => {
    if (locked) return;
    setSubmitAttempted(true);
    if (issues.length > 0) {
      editor.jumpTo(issues[0]!.anchor);
      return;
    }
    setResults([]);
    setOwnerTeamError(null);
    const payload = catalogDraftPayload({ draft });
    try {
      if (editing) {
        // An emptied description must CLEAR the stored one: omitting it
        // means "leave unchanged", `null` means "clear".
        await updateEnvironment.mutateAsync({
          environmentId: source.id,
          data: { ...payload, description: payload.description ?? null },
        });
        setSavedBaseline(draft);
      } else {
        await createEnvironment.mutateAsync({
          ...payload,
          ...(ownerTeamId ? { teamId: ownerTeamId } : {}),
        });
      }
      guard.markSaved();
      void navigate(LIST_HREF);
    } catch (error) {
      const failure = catalogSaveError({ error, fallback: "Failed to save the environment." });
      if ("team" in failure) {
        setOwnerTeamError(failure.team);
        editor.jumpTo(OWNER_ANCHOR);
      } else {
        setResults([{ key: "environment", label: "Environment", ok: false, message: failure.form }]);
      }
    }
  };
  useSaveShortcut({ onSave: () => void save(), enabled: !locked });

  const cancel = async () => {
    if (await guard.confirmDiscard()) {
      guard.markSaved();
      void navigate(LIST_HREF);
    }
  };

  const nameError = submitAttempted
    ? issues.find((issue) => issue.anchor === ANCHORS.name)?.message
    : undefined;
  const fieldsError = submitAttempted
    ? issues.find((issue) => issue.anchor === ANCHORS.fields)?.message
    : undefined;
  const attachedCount = editing ? source.systemIds.length : 0;
  const summary = editing
    ? [
        saveSummaryLine({ mode: "update", noun: "environment", name: draft.name, fields: draft.fields }),
        attachedCount === 0
          ? "No systems are attached yet."
          : `Checks on ${attachedCount === 1 ? "1 attached system" : `${attachedCount} attached systems`} read the new values on their next run.`,
      ]
    : [saveSummaryLine({ mode: "create", noun: "environment", name: draft.name, fields: draft.fields }), "Attach systems from the Environments list after saving."];

  return (
    <PageLayout
      title={
        editing
          ? draft.name.trim() || source.name
          : mode === "clone"
            ? "Clone environment"
            : "New environment"
      }
      subtitle={
        (editing && source.description?.trim()) ||
        "Where systems run, such as production, staging or a region, with its own custom fields."
      }
      maxWidth="full"
      loading={gate.accessLoading}
      allowed={gate.allowed}
    >
      {locked && lock.provenance && <GitOpsLockBanner provenance={lock.provenance} />}
      <EditorBody index={editor.indexProps}>
        <EditorSection
          {...editor.sectionProps("basics")}
          summary={draft.name.trim() || "No name yet"}
          description="What the environment is called and what runs there."
        >
          {mode === "clone" && source && (
            <Alert variant="info">
              <AlertIcon>
                <Copy className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>Cloned from {source.name}</AlertTitle>
                <AlertDescription>{CLONE_SCOPE_NOTE}</AlertDescription>
              </AlertContent>
            </Alert>
          )}
          <CatalogBasicsFields
            anchors={ANCHORS}
            prefix="environment"
            draft={draft}
            onChange={patch}
            nameError={nameError}
            namePlaceholder="e.g. Production"
            descriptionPlaceholder="e.g. Live production traffic"
            disabled={locked}
          />
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("fields")}
          summary={customFieldsSummary({ fields: draft.fields })}
          description="Values such as a base URL, region or tier. Health checks on systems in this environment can use them, so one check works in every environment."
        >
          {locked ? (
            <p className="text-sm text-muted-foreground">
              Managed by GitOps: change the fields in the source repository.
            </p>
          ) : (
            <CustomFieldsEditor
              id={ANCHORS.fields}
              fields={draft.fields}
              onChange={(fields) => patch({ fields })}
              scope="environment"
              error={fieldsError}
            />
          )}
        </EditorSection>

        {!editing && (
          <EditorSection
            {...editor.sectionProps("ownership")}
            summary={ownerTeamId ? "Owned by the selected team" : "No owning team"}
            description="The owning team can edit and delete the environment. Everyone can see it and attach their systems."
          >
            <div id={OWNER_ANCHOR}>
              <TeamOwnershipPicker
                value={ownerTeamId}
                onChange={(id) => {
                  setOwnerTeamId(id);
                  setOwnerTeamError(null);
                }}
                allowGlobal={allowGlobal}
                error={ownerTeamError}
              />
            </div>
          </EditorSection>
        )}

        {editing && (
          <EditorSection
            {...editor.sectionProps("access")}
            summary="Teams that can edit this environment"
            description="Changes here apply at once, separately from Save."
          >
            <TeamAccessEditor
              resourceType={catalogResourceTypes.environment}
              resourceId={source.id}
              compact
              expanded
            />
          </EditorSection>
        )}

        <EditorSaveBar
          mode={editing ? "edit" : "create"}
          createLabel="Add environment"
          saveLabel="Save changes"
          summary={summary}
          issues={locked ? [] : issues}
          dirty={dirty}
          saving={saving}
          results={results}
          readOnlyReason={locked ? "Managed by GitOps" : undefined}
          onSave={() => void save()}
          onDiscard={editing ? () => setDraft(savedBaseline) : undefined}
          onCancel={() => void cancel()}
          onJump={editor.jumpTo}
        />
      </EditorBody>
    </PageLayout>
  );
};
