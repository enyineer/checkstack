import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { isRefusal, usePluginClient, wrapInSuspense } from "@checkstack/frontend-api";
import { resolveRoute, doneText, CHANGES_SAVED, editorTitle } from "@checkstack/common";
import {
  AnnouncementApi,
  announcementRoutes,
  type Announcement,
  type AnnouncementDisplayMode,
  type AnnouncementSeverity,
  type AnnouncementVisibility,
} from "@checkstack/announcement-common";
import {
  NotFound,
  Button,
  DateTimePicker,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  FormError,
  FormRow,
  Input,
  Label,
  MarkdownEditor,
  PageLayout,
  QueryErrorState,
  SegmentedControl,
  Toggle,
  useEditorForm,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
} from "@checkstack/ui";
import { ANNOUNCEMENT_FIELD_LABELS } from "../components/announcementFacets";
import { AnnouncementBannerStrip } from "../components/AnnouncementBanner";
import { AnnouncementCard } from "../components/DashboardAnnouncements";
import {
  ANNOUNCEMENT_FIELD_IDS,
  ANNOUNCEMENT_SECTIONS,
  DISPLAY_MODE_CHOICES,
  SEVERITY_DESCRIPTIONS,
  VISIBILITY_CHOICES,
  announcementDraft,
  announcementDraftDirty,
  announcementIssues,
  announcementPayload,
  announcementUpdatePayload,
  draftStatus,
  messageSummary,
  parseLocalTime,
  placementSummary,
  scheduleSummary,
  toLocalInput,
  type AnnouncementDraft,
} from "./announcementEditor.logic";

const SEVERITY_OPTIONS: ReadonlyArray<{ value: AnnouncementSeverity; label: string }> = [
  { value: "info", label: "Info" },
  { value: "warning", label: "Warning" },
  { value: "critical", label: "Critical" },
];

const STATUS_WORDS: Record<ReturnType<typeof draftStatus>, string> = {
  active: "people see it now",
  scheduled: "it shows once its start time arrives",
  expired: "its end time has passed",
  inactive: "turned off",
};

/** One labeled date and time field (the shared picker) with a Clear button. */
function TimeField({
  id,
  label,
  hint,
  error,
  value,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  error: string | undefined;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div
      className="space-y-1.5"
      id={id}
      tabIndex={-1}
      role="group"
      aria-labelledby={`${id}-label`}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `${id}-error` : undefined}
    >
      <Label id={`${id}-label`} optional>{label}</Label>
      <div className="flex min-h-9 items-center gap-2">
        <DateTimePicker
          value={parseLocalTime(value) ?? null}
          onValueChange={(date) => onChange(toLocalInput(date ?? undefined))}
        />
        {value !== "" && (
          <Button variant="ghost" size="sm" onClick={() => onChange("")}>
            Clear
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
      <FormError id={`${id}-error`} className="text-xs">{error}</FormError>
    </div>
  );
}

/**
 * The full-page announcement editor (`/settings/announcements/new` and
 * `/settings/announcements/:announcementId/edit`). One page in the order a
 * person decides: the message and its severity, where and for whom it shows,
 * when it shows, then a live preview of the banner and the Home card.
 */
const AnnouncementEditorPageContent: React.FC = () => {
  const { announcementId } = useParams<{ announcementId: string }>();
  const mode: "create" | "edit" = announcementId ? "edit" : "create";
  const navigate = useNavigate();
  const client = usePluginClient(AnnouncementApi);
  const listHref = resolveRoute(announcementRoutes.routes.manage);

  const createMutation = client.createAnnouncement.useGatedMutation({
    toast: { ok: doneText({ thing: "Announcement", done: "created" }), fail: "Could not create the announcement" },
  });
  const updateMutation = client.updateAnnouncement.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not update the announcement" },
    gateInput: { id: announcementId ?? "" },
  });
  const gate = mode === "create" ? createMutation : updateMutation;

  // There is no single-announcement read: the editor finds its record in the
  // manage list (fresh, `gcTime: 0` via the loader options).
  const editor = useEditorForm({
    useLoader: (options) =>
      client.listAllAnnouncements.useGatedQuery(undefined, {
        ...options,
        enabled: mode === "edit",
      }),
    key: () => announcementId ?? "",
    toForm: (data) =>
      announcementDraft({
        announcement: data.announcements.find((item) => item.id === announcementId),
      }),
    initial: announcementDraft({}),
    isEqual: (a, b) => !announcementDraftDirty({ draft: a, baseline: b }),
  });
  const draft = editor.form;
  const saved = editor.data?.announcements.find((item) => item.id === announcementId);
  const patch = (change: Partial<AnnouncementDraft>) => editor.patch(change);

  const issues = announcementIssues({ draft });
  const sections = useEditorSections({
    prefix: "ann",
    sections: ANNOUNCEMENT_SECTIONS,
    issues,
  });
  const [saving, setSaving] = useState(false);
  // Fields turn red once Save was pressed; from then on they follow the typing.
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const errorOf = (field: keyof typeof ANNOUNCEMENT_FIELD_IDS): string | undefined =>
    submitAttempted
      ? issues.find((issue) => issue.anchor === ANNOUNCEMENT_FIELD_IDS[field])?.message
      : undefined;
  const errorIdOf = (field: keyof typeof ANNOUNCEMENT_FIELD_IDS) =>
    `${ANNOUNCEMENT_FIELD_IDS[field]}-error`;
  const guard = useUnsavedChangesGuard({ dirty: editor.dirty });

  const save = async () => {
    setSubmitAttempted(true);
    const first = issues[0];
    if (first) {
      sections.jumpTo(first.anchor);
      return;
    }
    const payload = announcementPayload({ draft });
    setSaving(true);
    try {
      if (mode === "create") {
        await createMutation.mutateAsync(payload);
      } else if (announcementId) {
        await updateMutation.mutateAsync({ id: announcementId, ...announcementUpdatePayload({ draft }) });
        editor.markSaved();
      }
      guard.markSaved();
      void navigate(listHref);
    } catch {
      // The mutation's toast reports the failure; the draft stays as is.
    } finally {
      setSaving(false);
    }
  };
  useSaveShortcut({ onSave: () => void save(), pending: saving, enabled: gate.allowed });

  const now = useMemo(() => new Date(), []);
  const preview: Announcement = {
    id: "preview",
    title: draft.title.trim() || "Untitled announcement",
    message: draft.message,
    severity: draft.severity,
    visibility: draft.visibility,
    displayMode: draft.displayMode,
    active: draft.active,
    createdBy: "",
    createdAt: now,
    updatedAt: now,
  };
  const title = editorTitle({ kind: "announcement", mode, name: saved?.title });

  const notFound = (
    <NotFound
      subject="announcement"
      backTo={{ label: "announcements", to: listHref }}
    />
  );

  if (mode === "edit" && editor.isLoading) {
    return (
      <PageLayout title={title} maxWidth="full" loading loadingKind="form">
        <div />
      </PageLayout>
    );
  }
  if (mode === "edit" && editor.isError && isRefusal(editor.error)) return notFound;
  if (mode === "edit" && editor.isError) {
    return (
      <PageLayout maxWidth="full" title={title}>
        <QueryErrorState error={editor.error} onRetry={editor.refetch} resource="announcement" />
      </PageLayout>
    );
  }
  if (mode === "edit" && editor.data && !saved) {
    return notFound;
  }

  const severityDescription = SEVERITY_DESCRIPTIONS[draft.severity];
  const display = DISPLAY_MODE_CHOICES.find((choice) => choice.value === draft.displayMode);
  const audience = VISIBILITY_CHOICES.find((choice) => choice.value === draft.visibility);
  const showsBanner = draft.displayMode === "banner" || draft.displayMode === "both";
  const showsCard = draft.displayMode === "dashboard" || draft.displayMode === "both";
  const schedule = scheduleSummary({ draft, now });

  return (
    <PageLayout
      title={title}
      subtitle="A message shown to everyone, for news that is not about one system."
      maxWidth="full"
      loading={gate.accessLoading}
      loadingKind="form"
      allowed={gate.allowed}
    >
      <EditorBody index={sections.indexProps}>
        <EditorSection
          {...sections.sectionProps("message")}
          summary={messageSummary({ draft })}
          description="What people read: a short title, the details and how urgent it is."
        >
          <FormRow
            label="Title"
            htmlFor={ANNOUNCEMENT_FIELD_IDS.title}
            required
            hint="The banner shows only the title until someone expands it."
            error={errorOf("title")}
            errorId={errorIdOf("title")}
          >
            <Input
              id={ANNOUNCEMENT_FIELD_IDS.title}
              value={draft.title}
              onChange={(event) => patch({ title: event.target.value })}
              placeholder="Planned maintenance on Saturday"
              invalid={errorOf("title") !== undefined}
              aria-describedby={errorOf("title") ? errorIdOf("title") : undefined}
            />
          </FormRow>
          <FormRow
            label="Message"
            htmlFor={ANNOUNCEMENT_FIELD_IDS.message}
            required
            error={errorOf("message")}
            errorId={errorIdOf("message")}
          >
            <MarkdownEditor
              id={ANNOUNCEMENT_FIELD_IDS.message}
              value={draft.message}
              onValueChange={(message) => patch({ message })}
              placeholder="What happens, when, and what people should do. Markdown works."
              rows={6}
              invalid={errorOf("message") !== undefined}
              ariaDescribedBy={errorIdOf("message")}
            />
          </FormRow>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Severity</p>
            <SegmentedControl
              ariaLabel="Severity"
              options={SEVERITY_OPTIONS}
              value={draft.severity}
              onValueChange={(severity: AnnouncementSeverity) => patch({ severity })}
            />
            <p className="text-xs text-muted-foreground">{severityDescription}</p>
          </div>
        </EditorSection>

        <EditorSection
          {...sections.sectionProps("placement")}
          summary={placementSummary({ draft })}
          description="Where the announcement appears and who sees it."
        >
          <div className="space-y-1.5">
            <p className="text-sm font-medium">{ANNOUNCEMENT_FIELD_LABELS.displayMode}</p>
            <SegmentedControl
              ariaLabel={ANNOUNCEMENT_FIELD_LABELS.displayMode}
              options={DISPLAY_MODE_CHOICES}
              value={draft.displayMode}
              onValueChange={(displayMode: AnnouncementDisplayMode) => patch({ displayMode })}
            />
            <p className="text-xs text-muted-foreground">{display?.description}</p>
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">{ANNOUNCEMENT_FIELD_LABELS.visibility}</p>
            <SegmentedControl
              ariaLabel={ANNOUNCEMENT_FIELD_LABELS.visibility}
              options={VISIBILITY_CHOICES}
              value={draft.visibility}
              onValueChange={(visibility: AnnouncementVisibility) => patch({ visibility })}
            />
            <p className="text-xs text-muted-foreground">{audience?.description}</p>
          </div>
        </EditorSection>

        <EditorSection
          {...sections.sectionProps("schedule")}
          summary={schedule}
          description="Show it now or plan it ahead, and end it on its own."
        >
          <div className="flex items-start gap-3">
            <Toggle
              id="ann-active"
              checked={draft.active}
              onCheckedChange={(active) => patch({ active })}
            />
            <div>
              <Label htmlFor="ann-active">Show this announcement</Label>
              <p className="text-xs text-muted-foreground">
                Turn it off to hide it without deleting it.
              </p>
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <TimeField
              id={ANNOUNCEMENT_FIELD_IDS.startsAt}
              label="Show from"
              hint="Leave empty to show it right away."
              error={errorOf("startsAt")}
              value={draft.startsAt}
              onChange={(startsAt) => patch({ startsAt })}
            />
            <TimeField
              id={ANNOUNCEMENT_FIELD_IDS.expiresAt}
              label="Hide after"
              hint="Leave empty to show it until you remove it."
              error={errorOf("expiresAt")}
              value={draft.expiresAt}
              onChange={(expiresAt) => patch({ expiresAt })}
            />
          </div>
          <p className="rounded-md border border-border bg-surface-inset px-3 py-2 text-sm text-muted-foreground" aria-live="polite">
            {schedule}. Once saved, {STATUS_WORDS[draftStatus({ draft, now })]}.
          </p>
        </EditorSection>

        <EditorSection
          {...sections.sectionProps("preview")}
          summary={display?.label}
          description="How it looks for the placement you chose. Expand it to see the message."
        >
          {showsBanner && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Banner above every page</p>
              <div className="overflow-hidden rounded-md border border-border bg-background">
                <AnnouncementBannerStrip announcement={preview} />
              </div>
            </div>
          )}
          {showsCard && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Card on Home</p>
              <ul className="list-none"><AnnouncementCard announcement={preview} /></ul>
            </div>
          )}
        </EditorSection>

        <EditorSaveBar
          mode={mode}
          createLabel="Create announcement"
          summary={[
            `${messageSummary({ draft })}.`,
            `${placementSummary({ draft })}.`,
            `${schedule}.`,
          ]}
          issues={issues}
          dirty={editor.dirty}
          pending={saving}
          onSave={() => void save()}
          onDiscard={mode === "edit" ? editor.reset : undefined}
          onCancel={() => void navigate(listHref)}
          onJump={sections.jumpTo}
        />
      </EditorBody>
    </PageLayout>
  );
};

export const AnnouncementEditorPage = wrapInSuspense(AnnouncementEditorPageContent);
