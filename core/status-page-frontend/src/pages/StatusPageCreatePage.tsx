import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  EditorBody,
  EditorSaveBar,
  EditorSection,
  Input,
  PageLayout,
  Panel,
  ResourcePicker,
  useEditorSections,
  useLocalResourceSource,
  useSaveShortcut,
  useUnsavedChangesGuard,
  type EditorSaveResult,
  FormGrid,
  FormRow,
} from "@checkstack/ui";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { resolveRoute, userFacingErrorText, owningTeamSummary } from "@checkstack/common";
import {
  StatusPageApi,
  statusPageAccess,
  statusPageRoutes,
} from "@checkstack/status-page-common";
import { TeamOwnershipPicker } from "@checkstack/auth-frontend";
import { slugify } from "../utils/slugify";
import { useStatusPageScopeOptions } from "../scope/useStatusPageScopeOptions";
import { EMPTY_SCOPE_OPTIONS } from "../scope/scope-options.logic";
import {
  CREATE_FIELD_IDS,
  CREATE_PREFIX,
  CREATE_SECTIONS,
  EMPTY_CREATE_DRAFT,
  createIssues,
  createPayload,
  environmentsSummary,
  publicPathFor,
  type CreateSectionId,
  type StatusPageCreateDraft,
} from "./status-page-create.logic";

/**
 * "New status page": the one-page create editor. It asks only for what a
 * page needs to exist (a title, its public address, the environments it
 * covers and the owning team), creates the page as an unpublished draft and
 * lands in the builder, where widgets, visibility, branding and publishing
 * live. One flow: create here, build and publish there.
 */
export const StatusPageCreatePage: React.FC = () => {
  const client = usePluginClient(StatusPageApi);
  const navigate = useNavigate();
  const accessApi = useApi(accessApiRef);
  // Create-capability verdict, derived from the contract (global manage
  // holders and team-scoped creators both pass).
  const createAccess = accessApi.useProcedureAccess(
    StatusPageApi.contract.createStatusPage,
  );
  // `allowGlobal` on the ownership picker needs the true global-manage grant.
  const { allowed: canCreateGlobal } = accessApi.useAccess(
    statusPageAccess.page.manage,
  );

  const [draft, setDraft] = useState<StatusPageCreateDraft>(EMPTY_CREATE_DRAFT);
  // The slug follows the title UNTIL the user edits the slug themselves.
  const [slugEdited, setSlugEdited] = useState(false);
  // Fields say what is wrong from the first attempt on.
  const [attempted, setAttempted] = useState(false);
  const [results, setResults] = useState<EditorSaveResult[]>([]);
  const patch = (next: Partial<StatusPageCreateDraft>) =>
    setDraft((current) => ({ ...current, ...next }));

  const scopeRead = useStatusPageScopeOptions();
  const { environments } = readyData(scopeRead) ?? EMPTY_SCOPE_OPTIONS;
  const environmentSource = useLocalResourceSource({ items: environments });

  const issues = useMemo(
    () => createIssues({ draft, requireTeam: !canCreateGlobal }),
    [draft, canCreateGlobal],
  );
  const editor = useEditorSections<CreateSectionId>({
    prefix: CREATE_PREFIX,
    sections: CREATE_SECTIONS,
    issues,
    initialExpanded: ["basics", "ownership"],
  });

  const dirty =
    draft.title !== "" ||
    draft.slug !== "" ||
    draft.publishedEnvironmentIds.length > 0 ||
    draft.teamId !== null;
  const guard = useUnsavedChangesGuard({ dirty });

  const createMutation = client.createStatusPage.useMutation();
  const publicPath = publicPathFor({ slug: draft.slug });
  const publicUrl = `${globalThis.location?.origin ?? ""}${publicPath}`;

  const save = async () => {
    if (createMutation.isPending) return;
    setAttempted(true);
    const first = issues[0];
    if (first) {
      editor.jumpTo(first.anchor);
      return;
    }
    setResults([]);
    try {
      const page = await createMutation.mutateAsync(createPayload({ draft }));
      guard.markSaved();
      navigate(resolveRoute(statusPageRoutes.routes.builder, { id: page.id }));
    } catch (error) {
      setResults([
        {
          key: "create",
          label: "Create status page",
          ok: false,
          message: userFacingErrorText({ error }),
        },
      ]);
    }
  };
  useSaveShortcut({ onSave: () => void save(), pending: createMutation.isPending });

  const leave = async () => {
    if (await guard.confirmDiscard()) {
      navigate(resolveRoute(statusPageRoutes.routes.list));
    }
  };

  const errorOf = (fieldId: string) =>
    attempted ? issues.find((issue) => issue.anchor === fieldId)?.message : undefined;

  const envCount = draft.publishedEnvironmentIds.length;

  return (
    <PageLayout
      title="New status page"
      subtitle="Name the page and pick its address. You add blocks and publish it in the builder next."
      maxWidth="full"
      allowed={createAccess.allowed}
      loading={createAccess.loading}
      loadingKind="form"
    >
      <EditorBody index={editor.indexProps}>
        <EditorSection
          {...editor.sectionProps("basics")}
          description="What visitors see in the page header, and where the page lives."
          summary={draft.title ? `${draft.title} at ${publicPath}` : `New page at ${publicPath}`}
        >
          <FormGrid>
            <FormRow
              label="Title"
              htmlFor={CREATE_FIELD_IDS.title}
              required
              error={errorOf(CREATE_FIELD_IDS.title)}
            >
              <Input
                id={CREATE_FIELD_IDS.title}
                value={draft.title}
                autoFocus
                onChange={(event) => {
                  const title = event.target.value;
                  patch(slugEdited ? { title } : { title, slug: slugify(title) });
                }}
                placeholder="Acme Status"
              />
            </FormRow>
            <FormRow
              label="Address"
              htmlFor={CREATE_FIELD_IDS.slug}
              required
              hint="Filled in from the title until you change it."
              error={errorOf(CREATE_FIELD_IDS.slug)}
            >
              <Input
                id={CREATE_FIELD_IDS.slug}
                value={draft.slug}
                onChange={(event) => {
                  setSlugEdited(true);
                  patch({ slug: slugify(event.target.value) });
                }}
                placeholder="acme"
              />
            </FormRow>
          </FormGrid>
          <Panel surface="inset" className="mt-4 py-2">
            <p className="text-xs text-muted-foreground">Public address once published</p>
            <p
              className="[overflow-wrap:anywhere] font-mono text-sm text-foreground"
              data-testid="status-page-public-url"
            >
              {publicUrl}
            </p>
          </Panel>
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("environments")}
          description="Which environments the page reports on. You can change this later in the builder."
          summary={environmentsSummary({ count: envCount })}
        >
          <FormRow
            label="Visible environments"
            htmlFor={CREATE_FIELD_IDS.environments}
            hint="Leave empty to show all environments. When set, the page shows status, incidents, maintenance and uptime only for systems in the selected environments."
          >
            <ResourcePicker
              id={CREATE_FIELD_IDS.environments}
              mode="multiple"
              noun="environment"
              value={draft.publishedEnvironmentIds}
              onValueChange={(next) =>
                patch({
                  publishedEnvironmentIds: Array.isArray(next)
                    ? next
                    : next
                      ? [next]
                      : [],
                })
              }
              search={environmentSource.search}
              resolveSelected={environmentSource.resolveSelected}
            />
          </FormRow>
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("ownership")}
          description="The owning team can edit the page and share it with other teams."
          summary={owningTeamSummary({ teamId: draft.teamId, required: !canCreateGlobal })}
        >
          <TeamOwnershipPicker
            value={draft.teamId}
            onChange={(teamId) => patch({ teamId })}
            allowGlobal={canCreateGlobal}
          />
        </EditorSection>

        <EditorSaveBar
          mode="create"
          createLabel="Create status page"
          summary={[
            `Creates an unpublished draft at ${publicPath} and opens the builder.`,
          ]}
          issues={issues}
          dirty={dirty}
          pending={createMutation.isPending}
          results={results}
          onSave={() => void save()}
          onCancel={() => void leave()}
          onJump={editor.jumpTo}
        />
      </EditorBody>
    </PageLayout>
  );
};
