import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { EyeOff } from "lucide-react";
import {
  Button,
  CopyButton,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  FormGrid,
  FormRow,
  Input,
  MetaLine,
  NotFound,
  PageLayout,
  QueryErrorState,
  ResourcePicker,
  RowActionMenu,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  formatDateTime,
  standaloneLinkClass,
  parseServerValidationData,
  useAjvReady,
  useConfirm,
  useEditorForm,
  useEditorSections,
  useLocalResourceSource,
  useMediaQuery,
  useSaveShortcut,
  useToast,
  useUnsavedChangesGuard,
  validateAgainstJsonSchema,
  withToast,
  type JsonSchema,
} from "@checkstack/ui";
import {
  accessApiRef,
  isObjectMissing,
  readyData,
  useApi,
  useBreadcrumbLabel,
  usePluginClient,
} from "@checkstack/frontend-api";
import { CHANGES_SAVED, resolveRoute } from "@checkstack/common";
import {
  StatusPageApi,
  statusPageResourceTypes,
  statusPageRoutes,
  statusPublicRoutes,
  type StatusPageBlock,
  type StatusPageVisibility,
  type WidgetTypeDescriptor,
} from "@checkstack/status-page-common";
import {
  MissingAccessNotice,
  ResourceManagedBy,
  type InheritedFrom,
} from "@checkstack/auth-frontend";
import { useStatusPageScopeOptions } from "../scope/useStatusPageScopeOptions";
import { EMPTY_SCOPE_OPTIONS } from "../scope/scope-options.logic";
import { useManageableScopeSystems } from "../scope/useManageableScopeSystems";
import { selectedSystemIds } from "../scope/selected-systems.logic";
import { BlocksEditor } from "../components/builder/BlocksEditor";
import { BrandColorField } from "../components/builder/BrandColorField";
import { CustomDomainSection } from "../components/builder/CustomDomainSection";
import { PagePreview } from "../components/builder/PagePreview";
import { SubscribersSection } from "../components/builder/SubscribersSection";
import {
  configOf,
  layoutIssuesByBlock,
  withWidgetDefaults,
} from "../components/widget-config.logic";
import { statusPageAddress } from "./status-page-address.logic";
import { environmentsSummary } from "./status-page-create.logic";
import {
  BUILDER_FIELD_IDS,
  BUILDER_PREFIX,
  PUBLICATION_WORD,
  blocksSummary,
  builderIssues,
  builderSections,
  publicationState,
  saveSummary,
  type BuilderSectionId,
} from "./status-page-builder.logic";

/** From here on the preview has its own column; below it is a second pane. */
const SIDE_PREVIEW = "(min-width: 1280px)";

/** What the page is called while its own name is not known. */
const PAGE_NAME = "Status page";

/**
 * The status page builder: the page's blocks and look, and everything around
 * its publication. Two kinds of change live here. The blocks are a draft until
 * "Publish"; the page's name, address, visibility and look are live with "Save
 * changes". The custom domain and the email settings work at once, and say so.
 */
export const StatusPageBuilderPage: React.FC = () => {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const client = usePluginClient(StatusPageApi);
  // Publishing, custom domains and subscribers are an admin rule (global),
  // separate from editing the page, so derive the verdict from the procedure.
  const accessApi = useApi(accessApiRef);
  const { allowed: canPublish } = accessApi.useProcedureAccess(
    StatusPageApi.contract.publishStatusPage,
  );
  // May the caller edit THIS page? (Global rule, or a team role on the page.)
  const { allowed: canEditPage, loading: editAccessLoading } =
    accessApi.useProcedureAccess(StatusPageApi.contract.updateStatusPage, {
      id,
    });

  const pageRead = client.getStatusPage.useGatedQuery({ id }, { gcTime: 0, keepOnError: true });
  const page = readyData(pageRead);
  useBreadcrumbLabel({
    routeId: statusPageRoutes.routes.builder.id,
    label: page?.title,
  });
  // The saved draft resolved with real data (refetched after each save: the
  // update mutation invalidates this plugin's queries). A preview that cannot
  // be loaded shows the blocks as "save to preview" (a neutral fallback).
  const resolvedDraft = readyData(client.previewStatusPage.useGatedQuery({ id }));
  const resolvedById = useMemo(
    () => new Map((resolvedDraft?.blocks ?? []).map((block) => [block.id, block])),
    [resolvedDraft],
  );
  const widgetTypesRead = client.listWidgetTypes.useGatedQuery({});
  // Seed the draft only once the widget schemas are known (or cannot be
  // loaded), so their defaults are part of the baseline: a pristine page then
  // compares equal and shows no "unsaved changes" (UX critic M8).
  const widgetTypesSettled = widgetTypesRead.state !== "loading";
  // Systems / groups / environments come from whichever plugin contributes
  // them (the catalog) through StatusPageScopeSourceSlot. A failed load is
  // named above the blocks; the pickers then offer only what is selected.
  const scopeRead = useStatusPageScopeOptions();
  const {
    systems: allSystems,
    groups,
    environments,
    systemAccess,
  } = readyData(scopeRead) ?? EMPTY_SCOPE_OPTIONS;
  const environmentSource = useLocalResourceSource({ items: environments });
  const widgetTypesData = readyData(widgetTypesRead);
  const widgetTypes = useMemo(
    () => widgetTypesData?.widgetTypes ?? [],
    [widgetTypesData],
  );
  // Subscriber category labels come from the widgets that declare them.
  const categoryLabels = useMemo(
    () =>
      new Map(
        widgetTypes.flatMap((w) =>
          w.subscriptionCategory
            ? [[w.subscriptionCategory.id, w.subscriptionCategory.label] as const]
            : [],
        ),
      ),
    [widgetTypes],
  );
  // The page follows the systems its (saved) widgets show: configuration
  // access, so editing it needs a role on every one of them.
  const savedSystemIds = useMemo(
    () => selectedSystemIds({ blocks: page?.draftLayout ?? [] }),
    [page?.draftLayout],
  );
  const savedInheritance = useMemo<InheritedFrom | undefined>(
    () =>
      systemAccess && savedSystemIds.length > 0
        ? {
            parentType: systemAccess.objectType,
            parentIds: savedSystemIds,
            kind: "configuration",
          }
        : undefined,
    [systemAccess, savedSystemIds],
  );
  const withDefaults = (stored: readonly StatusPageBlock[]) =>
    withWidgetDefaults({
      blocks: stored,
      schemaOf: (type) =>
        widgetTypes.find((w) => w.id === type)?.configSchema as
          | JsonSchema
          | undefined,
    });

  // The editable draft, seeded once per page id (a background refetch of the
  // same page never wipes in-progress edits).
  const editor = useEditorForm({
    data: page && widgetTypesSettled ? page : undefined,
    key: (p) => p.id,
    toForm: (p) => ({
      title: p.title,
      slug: p.slug,
      visibility: p.visibility as StatusPageVisibility,
      brandColor: p.theme.brandColorHsl ?? "",
      logoUrl: p.theme.logoUrl ?? "",
      blocks: withDefaults(p.draftLayout as StatusPageBlock[]),
      // Empty = publish all environments (backward-compatible default).
      publishedEnvironmentIds: p.publishedEnvironmentIds ?? [],
    }),
    initial: {
      title: "",
      slug: "",
      visibility: "public" as StatusPageVisibility,
      brandColor: "",
      logoUrl: "",
      blocks: [] as StatusPageBlock[],
      publishedEnvironmentIds: [] as string[],
    },
  });
  const {
    title,
    slug,
    visibility,
    brandColor,
    logoUrl,
    blocks,
    publishedEnvironmentIds,
  } = editor.form;
  // Pickers offer only systems the caller may manage (the backend rejects the
  // rest), plus whatever the page already references so it stays removable.
  const keepSystemIds = useMemo(() => selectedSystemIds({ blocks }), [blocks]);
  const { systems } = useManageableScopeSystems({
    systems: allSystems,
    systemAccess,
    keepIds: keepSystemIds,
  });
  // The preview is beside the form where there is room for both, else a pane of
  // its own, so it is not buried below the whole form.
  const sidePreview = useMediaQuery({ query: SIDE_PREVIEW });
  const [pane, setPane] = useState<"edit" | "preview">("edit");
  const confirm = useConfirm();
  const updateMutation = client.updateStatusPage.useMutation();
  const publishMutation = client.publishStatusPage.useMutation();
  const unpublishMutation = client.unpublishStatusPage.useMutation();
  // Problems are shown from the first save attempt on. A block's own come from
  // its widget's served schema, and from the server for the last save.
  const [attempted, setAttempted] = useState(false);
  const [serverIssues, setServerIssues] = useState<{
    byBlock: Record<string, Record<string, string>>;
    unmapped: string[];
  }>({ byBlock: {}, unmapped: [] });
  const descriptorOf = (type: string): WidgetTypeDescriptor | undefined =>
    widgetTypes.find((w) => w.id === type);
  const ajvReady = useAjvReady(); // block config problems use lazily loaded Ajv
  const configErrors = useMemo(() => {
    const byBlock: Record<string, Record<string, string>> = {};
    for (const block of blocks) {
      const schema = widgetTypes.find((w) => w.id === block.type)?.configSchema;
      if (!schema) continue;
      const problems = validateAgainstJsonSchema({
        schema: schema as JsonSchema,
        value: configOf(block),
      });
      if (problems.length === 0) continue;
      byBlock[block.id] = Object.fromEntries(
        problems.map((problem) => [problem.path, problem.message]),
      );
    }
    return byBlock;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ajvReady re-derives the errors once Ajv has loaded
  }, [blocks, widgetTypes, ajvReady]);
  const blockErrors = (blockId: string): Record<string, string> => ({
    ...serverIssues.byBlock[blockId],
    ...(attempted ? configErrors[blockId] : {}),
  });
  const issues = builderIssues({
    title,
    slug,
    logoUrl,
    blockNames: new Map(
      blocks.map((block) => [
        block.id,
        block.label?.trim() || (descriptorOf(block.type)?.displayName ?? "a block"),
      ]),
    ),
    invalidBlockIds: blocks
      .filter(({ id: blockId }) => configErrors[blockId] ?? serverIssues.byBlock[blockId])
      .map((block) => block.id),
    serverMessages: serverIssues.unmapped,
  });
  const sections = useMemo(() => builderSections({ canPublish }), [canPublish]);
  const editorSections = useEditorSections<BuilderSectionId>({
    prefix: BUILDER_PREFIX,
    sections,
    issues,
    initialExpanded: ["blocks", "page"],
  });
  const errorOf = (fieldId: string) =>
    attempted ? issues.find((issue) => issue.anchor === fieldId)?.message : undefined;
  const busy =
    updateMutation.isPending ||
    publishMutation.isPending ||
    unpublishMutation.isPending;

  const { dirty } = editor;
  const guard = useUnsavedChangesGuard({ dirty });
  const state = publicationState({
    published: page?.published ?? false,
    blocks,
    publishedBlocks:
      page?.publishedLayout === undefined || page.publishedLayout === null
        ? null
        : withDefaults(page.publishedLayout as StatusPageBlock[]),
  });

  const buildPatch = () => ({
    id,
    title: title.trim(),
    slug,
    visibility,
    // `mode` has no control here, so it is left out: the stored one stays.
    theme: {
      brandColorHsl: brandColor || null,
      logoUrl: logoUrl.trim() || null,
    },
    draftLayout: blocks.map((block) => ({
      ...block,
      config: configOf(block),
    })),
    // Empty array persists as "all environments" (null) on the backend.
    publishedEnvironmentIds,
  });

  /** A save whose config problems land on the blocks, not in a toast. */
  const saveDraft = async ({ ok }: { ok?: string }): Promise<boolean> => {
    setAttempted(true);
    // What the server said about the last save is out of date now.
    setServerIssues({ byBlock: {}, unmapped: [] });
    const first = builderIssues({
      title,
      slug,
      logoUrl,
      blockNames: new Map(),
      invalidBlockIds: Object.keys(configErrors),
      serverMessages: [],
    })[0];
    if (first) {
      editorSections.jumpTo(first.anchor);
      return false;
    }
    const saved = await withToast(toast, updateMutation.mutateAsync(buildPatch()), {
      ok,
      fail: "Could not save",
      suppress: (error) => {
        const data =
          error && typeof error === "object" && "data" in error
            ? error.data
            : undefined;
        const parsed = parseServerValidationData(data);
        if (!parsed) return false;
        setServerIssues(
          layoutIssuesByBlock({
            issues: parsed.issues,
            blockIds: blocks.map((block) => block.id),
          }),
        );
        return true;
      },
    });
    if (!saved.ok) return false;
    setAttempted(false);
    editor.markSaved();
    return true;
  };

  const canSave = dirty && !busy && canEditPage;
  const save = async () => {
    if (canSave) await saveDraft({ ok: CHANGES_SAVED });
  };
  useSaveShortcut({ onSave: () => void save(), pending: updateMutation.isPending });

  const publish = async () => {
    // Publishing takes the saved draft, so save first; and if only the second
    // step fails, say that the first one did not.
    if (dirty && !(await saveDraft({}))) return;
    await withToast(toast, publishMutation.mutateAsync({ id }), {
      ok: "Published.",
      fail: dirty ? "Saved, but could not publish" : "Could not publish",
    });
  };

  const takeOffline = async () => {
    await confirm.confirmAction({
      action: "takeOffline",
      name: page?.title ?? "this page",
      effect: "Visitors will see a not found page until you publish it again.",
      run: () => unpublishMutation.mutateAsync({ id }),
    });
  };

  const loadingPage = (
    <PageLayout title={PAGE_NAME} loading loadingKind="form" maxWidth="full">
      {null}
    </PageLayout>
  );
  if (pageRead.state === "loading" || !widgetTypesSettled) return loadingPage;
  const notFound = (
    <NotFound
      subject="status page"
      backTo={{ label: "status pages", to: resolveRoute(statusPageRoutes.routes.list) }}
    />
  );
  if (isObjectMissing(pageRead)) return notFound;
  if (pageRead.state === "error") {
    return (
      <PageLayout title={PAGE_NAME}>
        <QueryErrorState
          error={pageRead.error}
          onRetry={() => void pageRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (!page) {
    return notFound;
  }

  if (!editor.isSeeded) return loadingPage;

  const leave = async () => {
    if (await guard.confirmDiscard()) {
      navigate(resolveRoute(statusPageRoutes.routes.list));
    }
  };

  // Settings of a published page are live on save, so the server lets only a
  // publisher show it to more people.
  const cannotGoPublic =
    page.published && !canPublish && page.visibility === "authenticated";
  const publicPath = resolveRoute(statusPublicRoutes.routes.page, { slug: page.slug });
  const publicAddress = statusPageAddress({
    origin: globalThis.location?.origin ?? "",
    path: publicPath,
  });
  const preview = (
    <PagePreview
      title={title}
      blocks={blocks}
      savedBlocks={editor.baseline.blocks}
      resolvedById={resolvedById}
      descriptorOf={descriptorOf}
      dirty={dirty}
    />
  );
  const showEditor = sidePreview || pane === "edit";

  return (
    <PageLayout
      title={page.title}
      maxWidth="full"
      status={{ kind: "neutral", label: PUBLICATION_WORD[state] }}
      meta={
        <MetaLine
          facts={[
            <span key="address" className="inline-flex min-w-0 items-center gap-1">
              {page.published ? (
                <a
                  href={publicPath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${standaloneLinkClass} [overflow-wrap:anywhere]`}
                >
                  {publicAddress}
                </a>
              ) : (
                <span className="[overflow-wrap:anywhere]">{publicAddress}</span>
              )}
              <CopyButton value={publicAddress} noun="address" size="sm" variant="ghost" />
            </span>,
            page.published &&
              page.publishedAt !== null &&
              `Published ${formatDateTime(page.publishedAt)}`,
          ]}
        />
      }
      moreActions={
        page.published && canEditPage ? (
          <RowActionMenu
            items={[
              {
                label: "Take offline",
                icon: EyeOff,
                tone: "danger",
                onClick: () => void takeOffline(),
              },
            ]}
          />
        ) : undefined
      }
    >
      {!editAccessLoading && !canEditPage && (
        <div className="mb-4">
          <MissingAccessNotice
            subject="this status page"
            action="edit"
            resourceType={statusPageResourceTypes.page}
            resourceId={id}
            inheritedFrom={savedInheritance}
          />
        </div>
      )}
      <div className="flex items-start gap-6">
        <EditorBody index={editorSections.indexProps} className="min-w-0 flex-1">
          {!sidePreview && (
            <SegmentedControl
              ariaLabel="What to show"
              value={pane}
              onValueChange={setPane}
              options={[
                { value: "edit", label: "Edit" },
                { value: "preview", label: "Preview" },
              ]}
            />
          )}
          {!showEditor && preview}
          {showEditor && (
            <>
              <EditorSection
                {...editorSections.sectionProps("blocks")}
                description="What the page shows, from top to bottom. Changes stay a draft until you publish."
                summary={blocksSummary({ count: blocks.length })}
              >
                {widgetTypesRead.state === "error" && (
                  <QueryErrorState
                    error={widgetTypesRead.error}
                    onRetry={() => void widgetTypesRead.refetch()}
                    resource="block types"
                  />
                )}
                {scopeRead.state === "error" && (
                  <QueryErrorState
                    error={scopeRead.error}
                    onRetry={() => void scopeRead.refetch()}
                    resource="systems and groups to pick from"
                  />
                )}
                <BlocksEditor
                  blocks={blocks}
                  onChange={(next) => editor.patch({ blocks: next })}
                  widgetTypes={widgetTypes}
                  scope={{ systems, groups }}
                  errorsOf={blockErrors}
                />
              </EditorSection>

              <EditorSection
                {...editorSections.sectionProps("page")}
                description={
                  page.published
                    ? "Name, address and look. Visitors see these changes as soon as you save."
                    : "Name, address and look."
                }
                summary={`${title} · ${visibility === "public" ? "Public" : "Signed-in users"} · ${environmentsSummary({ count: publishedEnvironmentIds.length })}`}
              >
                <FormGrid>
                  <FormRow
                    label="Title"
                    htmlFor={BUILDER_FIELD_IDS.title}
                    required
                    error={errorOf(BUILDER_FIELD_IDS.title)}
                  >
                    <Input
                      id={BUILDER_FIELD_IDS.title}
                      value={title}
                      onChange={(e) => editor.patch({ title: e.target.value })}
                    />
                  </FormRow>
                  <FormRow
                    label="Address"
                    htmlFor={BUILDER_FIELD_IDS.slug}
                    required
                    hint="The last part of the public address."
                    error={errorOf(BUILDER_FIELD_IDS.slug)}
                  >
                    <Input
                      id={BUILDER_FIELD_IDS.slug}
                      value={slug}
                      onChange={(e) => editor.patch({ slug: e.target.value })}
                    />
                  </FormRow>
                  <FormRow
                    label="Visibility"
                    htmlFor={BUILDER_FIELD_IDS.visibility}
                    hint={
                      cannotGoPublic
                        ? "Only somebody who may publish status pages can make this page public."
                        : undefined
                    }
                  >
                    <Select
                      value={visibility}
                      disabled={cannotGoPublic}
                      onValueChange={(v) =>
                        editor.patch({ visibility: v as StatusPageVisibility })
                      }
                    >
                      <SelectTrigger
                        id={BUILDER_FIELD_IDS.visibility}
                        aria-label="Visibility"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="public">Public (anyone)</SelectItem>
                        <SelectItem value="authenticated">
                          Internal (signed-in users)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </FormRow>
                  <FormRow
                    label="Link color"
                    htmlFor={BUILDER_FIELD_IDS.brandColor}
                    optional
                    hint="Your brand color. It is made a little darker or lighter where a link would be hard to read."
                  >
                    <BrandColorField
                      id={BUILDER_FIELD_IDS.brandColor}
                      hsl={brandColor}
                      onChange={(value) => editor.patch({ brandColor: value })}
                    />
                  </FormRow>
                  <FormRow
                    label="Logo"
                    htmlFor={BUILDER_FIELD_IDS.logoUrl}
                    optional
                    hint="The web address of a PNG or SVG image."
                    error={errorOf(BUILDER_FIELD_IDS.logoUrl)}
                    className="sm:col-span-2"
                  >
                    <Input
                      id={BUILDER_FIELD_IDS.logoUrl}
                      type="url"
                      value={logoUrl}
                      onChange={(e) => editor.patch({ logoUrl: e.target.value })}
                      placeholder="https://example.com/logo.svg"
                    />
                  </FormRow>
                  <FormRow
                    label="Visible environments"
                    htmlFor={BUILDER_FIELD_IDS.environments}
                    hint={
                      page.published && !canPublish && (page.publishedEnvironmentIds?.length ?? 0) > 0
                        ? "You can take environments away. Only somebody who may publish status pages can add one."
                        : "Leave empty to show all environments."
                    }
                    more={{
                      summary:
                        "When set, the page shows status, incidents, maintenance and uptime only for systems in the selected environments (a system in several environments appears when any of them is shown).",
                    }}
                    className="sm:col-span-2"
                  >
                    <ResourcePicker
                      id={BUILDER_FIELD_IDS.environments}
                      mode="multiple"
                      noun="environment"
                      value={publishedEnvironmentIds}
                      onValueChange={(next) =>
                        editor.patch({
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
                </FormGrid>
              </EditorSection>

              {canPublish && (
                <>
                  <EditorSection
                    {...editorSections.sectionProps("domain")}
                    description="Your own address for this page. Changes here work at once, without saving."
                    summary={page.customDomain?.domain ?? "No custom domain"}
                  >
                    <CustomDomainSection
                      pageId={id}
                      published={page.published}
                      customDomain={page.customDomain}
                    />
                  </EditorSection>
                  <EditorSection
                    {...editorSections.sectionProps("email")}
                    description="Who gets the updates of this page by email. Changes here work at once, without saving."
                    summary={page.emailSubscriptionsEnabled ? "On" : "Off"}
                  >
                    <SubscribersSection
                      pageId={id}
                      enabled={page.emailSubscriptionsEnabled}
                      signedInOnly={page.visibility !== "public"}
                      quota={page.emailSubscribersHourlyQuota}
                      verificationRequired={page.emailVerificationRequired}
                      categoryLabels={categoryLabels}
                    />
                  </EditorSection>
                </>
              )}

              <EditorSection
                {...editorSections.sectionProps("access")}
                description="Who can edit this page. It follows the systems its blocks show."
                summary="Who can edit this page"
              >
                <ResourceManagedBy
                  resourceType={statusPageResourceTypes.page}
                  resourceId={id}
                  inheritedFrom={savedInheritance}
                />
              </EditorSection>
            </>
          )}

          <EditorSaveBar
            mode="edit"
            summary={[saveSummary({ dirty, state, canPublish })]}
            issues={issues}
            dirty={dirty}
            pending={updateMutation.isPending}
            {...(!editAccessLoading && !canEditPage
              ? { readOnlyReason: "You cannot edit this page." }
              : {})}
            onSave={() => void save()}
            onDiscard={() => {
              setAttempted(false);
              setServerIssues({ byBlock: {}, unmapped: [] });
              editor.reset();
            }}
            onCancel={() => void leave()}
            onJump={(anchor) => {
              setPane("edit");
              editorSections.jumpTo(anchor);
            }}
            publish={
              canPublish && (
                <Button
                  variant={dirty ? "secondary" : "primary"}
                  onClick={() => void publish()}
                  disabled={busy || state === "published"}
                  title={state === "published" ? "Visitors already see these blocks" : undefined}
                >
                  {publishMutation.isPending
                    ? "Publishing..."
                    : page.published
                      ? "Publish changes"
                      : "Publish"}
                </Button>
              )
            }
          />
        </EditorBody>
        {sidePreview && <div className="w-96 shrink-0">{preview}</div>}
      </div>
    </PageLayout>
  );
};
