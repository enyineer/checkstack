import React, { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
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
import { Copy, Layers } from "lucide-react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { TeamOwnershipPicker } from "@checkstack/auth-frontend";
import {
  CATALOG_CLONE_FROM_PARAM,
  CatalogApi,
  catalogAccess,
  catalogConfigureHref,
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
  type CatalogDraftSource,
} from "../components/catalog-editor-page.logic";

type SectionId = "basics" | "fields" | "ownership";
const SECTIONS = [
  { id: "basics", title: "Basics" },
  { id: "fields", title: "Custom fields" },
  { id: "ownership", title: "Ownership" },
] as const satisfies ReadonlyArray<{ id: SectionId; title: string }>;

const ANCHORS = catalogFieldAnchors({ prefix: "system" });
const OWNER_ANCHOR = "system-owner";

/**
 * "New system" (`/systems/new`): the full-page create editor. With
 * `?cloneFrom=<id>` it is seeded from that system (a shallow copy: name,
 * description and custom fields). An existing system is edited on its hub's
 * Settings tab, not here. On save it returns to the Systems management mode,
 * which offers "add a health check" for the new system.
 */
export const SystemCreatePage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const cloneFrom = searchParams.get(CATALOG_CLONE_FROM_PARAM) ?? undefined;
  const client = usePluginClient(CatalogApi);
  // The clone source seeds the form once, so it must not be served stale
  // from cache (gcTime 0, see the query-invalidation rule).
  const sourceRead = client.getSystem.useGatedQuery(
    { systemId: cloneFrom ?? "" },
    { enabled: !!cloneFrom, gcTime: 0 },
  );
  const title = cloneFrom ? "Clone system" : "New system";

  if (cloneFrom) {
    if (sourceRead.state === "error") {
      return (
        <PageLayout title={title}>
          <QueryErrorState
            error={sourceRead.error}
            resource="the system to clone"
            onRetry={() => void sourceRead.refetch()}
          />
        </PageLayout>
      );
    }
    if (sourceRead.state === "denied") {
      return (
        <PageLayout title={title}>
          <AccessDenied message="You do not have access to the system to clone." />
        </PageLayout>
      );
    }
    const source = readyData(sourceRead);
    if (sourceRead.state === "ready" && !source) {
      return (
        <PageLayout title="System not found">
          <NotFound subject="System" message="The system to clone doesn't exist or has been removed." />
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
    return <SystemCreateForm key={source.id} source={source} />;
  }
  return <SystemCreateForm key="new" />;
};

const SystemCreateForm: React.FC<{
  /** The system a clone is seeded from. */
  source?: CatalogDraftSource;
}> = ({ source }) => {
  const navigate = useNavigate();
  const client = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const cloning = source !== undefined;
  const baseline = cloning
    ? draftFromSource({ source, mode: "clone" })
    : EMPTY_CATALOG_DRAFT;

  const [draft, setDraft] = useState<CatalogDraft>(baseline);
  const [ownerTeamId, setOwnerTeamId] = useState<string | null>(null);
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [results, setResults] = useState<EditorSaveResult[]>([]);

  // Global manage holders may create a team-less system; team-scoped
  // creators must pick an owning team.
  const { allowed: allowGlobal } = accessApi.useAccess(catalogAccess.system.manage);
  // Gate-fused: the page's verdict comes from the same procedure it calls.
  const createSystem = client.createSystem.useGatedMutation({});

  const issues = catalogDraftIssues<SectionId>({
    draft,
    anchors: ANCHORS,
    sections: { name: "basics", fields: "fields" },
  });
  const editor = useEditorSections<SectionId>({
    prefix: "system",
    sections: SECTIONS,
    issues,
  });
  const dirty =
    isDraftDirty({ draft, baseline }) || ownerTeamId !== null || cloning;
  const guard = useUnsavedChangesGuard({
    dirty: dirty && !createSystem.isPending,
    prompt: {
      title: "Discard this system?",
      description: "The new system has not been created yet. Leaving now discards it.",
      confirmLabel: "Discard",
    },
  });

  const patch = (next: Partial<CatalogDraft>) =>
    setDraft((current) => ({ ...current, ...next }));

  const save = async () => {
    setSubmitAttempted(true);
    if (issues.length > 0) {
      editor.jumpTo(issues[0]!.anchor);
      return;
    }
    setResults([]);
    setOwnerTeamError(null);
    try {
      const created = await createSystem.mutateAsync({
        ...catalogDraftPayload({ draft }),
        ...(ownerTeamId ? { teamId: ownerTeamId } : {}),
      });
      guard.markSaved();
      void navigate(catalogConfigureHref({ created: created.id }));
    } catch (error) {
      const failure = catalogSaveError({ error, fallback: "Failed to create the system." });
      if ("team" in failure) {
        setOwnerTeamError(failure.team);
        editor.jumpTo(OWNER_ANCHOR);
      } else {
        setResults([{ key: "system", label: "System", ok: false, message: failure.form }]);
      }
    }
  };
  useSaveShortcut({ onSave: () => void save() });

  const cancel = async () => {
    if (await guard.confirmDiscard()) {
      guard.markSaved();
      void navigate(catalogConfigureHref());
    }
  };

  const fieldsError = submitAttempted
    ? issues.find((issue) => issue.anchor === ANCHORS.fields)?.message
    : undefined;
  const nameError = submitAttempted
    ? issues.find((issue) => issue.anchor === ANCHORS.name)?.message
    : undefined;

  return (
    <PageLayout
      title={cloning ? "Clone system" : "New system"}
      subtitle="A system is one thing you monitor: a service, an API or a site."
      maxWidth="full"
      loading={createSystem.accessLoading}
      allowed={createSystem.allowed}
    >
      <EditorBody index={editor.indexProps}>
        <EditorSection
          {...editor.sectionProps("basics")}
          summary={draft.name.trim() || "No name yet"}
          description="What the system is called and what it does."
        >
          {cloning && source && (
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
            prefix="system"
            draft={draft}
            onChange={patch}
            nameError={nameError}
            namePlaceholder="e.g. Payments API"
            descriptionPlaceholder="Describe what this system does..."
          />
          {/* Steers new users away from "one system per environment", the
              most common onboarding mistake. A clone already has a source to
              learn the shape from, so the hint would be noise there. */}
          {!cloning && (
            <Alert variant="info">
              <AlertIcon>
                <Layers className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>One system, many environments</AlertTitle>
                <AlertDescription>
                  Do not create a system per stage. Create it once, then attach
                  environments (dev, staging, prod) and one health check runs
                  once per environment.
                </AlertDescription>
              </AlertContent>
            </Alert>
          )}
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("fields")}
          summary={customFieldsSummary({ fields: draft.fields })}
          description="Optional details such as an owner or a base URL. Use them in health-check settings so one check works for many systems."
        >
          <CustomFieldsEditor
            id={ANCHORS.fields}
            fields={draft.fields}
            onChange={(fields) => patch({ fields })}
            scope="system"
            error={fieldsError}
          />
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("ownership")}
          summary={ownerTeamId ? "Owned by the selected team" : "No owning team"}
          description="The owning team can edit the system and share it. Contacts, links, groups and team access are set on the system page after it exists."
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

        <EditorSaveBar
          mode="create"
          createLabel="Add system"
          summary={[
            saveSummaryLine({ mode: "create", noun: "system", name: draft.name, fields: draft.fields }),
            "Next, add a health check so its status reflects reality.",
          ]}
          issues={issues}
          dirty={dirty}
          saving={createSystem.isPending}
          results={results}
          onSave={() => void save()}
          onCancel={() => void cancel()}
          onJump={editor.jumpTo}
        />
      </EditorBody>
    </PageLayout>
  );
};
