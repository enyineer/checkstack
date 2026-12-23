import React, { useId, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import {
  accessApiRef,
  readyData,
  useApi,
  useBreadcrumbLabel,
  useMentions,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  extractErrorMessage,
  readSystemFilter,
  resolveRoute,
  countLabel,
} from "@checkstack/common";
import {
  maintenanceAccess,
  maintenanceRoutes,
  type MaintenanceWithSystems,
} from "@checkstack/maintenance-common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  Button,
  DateTimePicker,
  DurationInput,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  EmptyState,
  FormError,
  Input,
  Label,
  MarkdownEditor,
  PageLayout,
  QueryErrorState,
  Toggle,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
  FormGrid,
  FormRow,
  Panel,
  linkClass,
} from "@checkstack/ui";
import {
  ScopedResourcePicker,
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import { CalendarClock } from "lucide-react";
import { MaintenanceApi } from "../api";
import {
  deriveMaintenanceFieldErrors,
  describeMaintenanceWindow,
  draftFromMaintenance,
  endAtForDuration,
  isMaintenanceDraftDirty,
  maintenanceEditorIssues,
  maintenanceFieldAnchors,
  maintenanceSaveSummary,
  maintenanceWindowTiming,
  moveWindowStart,
  newMaintenanceDraft,
  windowDurationMs,
  type MaintenanceDraft,
  type MaintenanceFormField,
  type MaintenanceSectionId,
} from "./maintenanceEditor.logic";

type Mode = "create" | "edit";

const CREATE_SECTIONS = [
  { id: "what", title: "What" },
  { id: "when", title: "When" },
  { id: "systems", title: "Affected systems" },
  { id: "notifications", title: "Notifications" },
  { id: "ownership", title: "Ownership" },
] as const satisfies ReadonlyArray<{ id: MaintenanceSectionId; title: string }>;

// Ownership is decided once, on create; an existing window's team access is
// managed on its detail page.
const EDIT_SECTIONS = CREATE_SECTIONS.filter(
  (section) => section.id !== "ownership",
);

const DURATION_PRESETS = ["30m", "1h", "2h", "4h", "1d"] as const;

const detailPath = (id: string) =>
  resolveRoute(maintenanceRoutes.routes.detail, { maintenanceId: id });

/**
 * The maintenance editor: ONE page for scheduling a new window
 * (`/maintenance/new`, `?system=` pre-selects a system) and for editing one
 * (`/maintenance/:maintenanceId/edit`). Sections follow the order a user
 * decides in: what is being done, when, which systems it affects, whether
 * health notifications are held back and (on create) which team owns it. One
 * Save in the sticky save bar; with blockers it jumps to the first one.
 */
const MaintenanceEditorPageContent: React.FC = () => {
  const { maintenanceId } = useParams<{ maintenanceId: string }>();
  const [searchParams] = useSearchParams();
  const client = usePluginClient(MaintenanceApi);

  // Seeds the form once: `gcTime: 0` so reopening the editor never shows a
  // cached pre-save copy while the refetch races the one-shot seed.
  const maintenanceRead = client.getMaintenance.useGatedQuery(
    { id: maintenanceId ?? "" },
    { enabled: !!maintenanceId, gcTime: 0 },
  );
  const maintenance = readyData(maintenanceRead) ?? undefined;
  useBreadcrumbLabel({
    routeId: maintenanceRoutes.routes.detail.id,
    label: maintenance?.title,
  });

  if (!maintenanceId) {
    const presetSystemId = readSystemFilter({ searchParams });
    return (
      <MaintenanceEditorForm
        mode="create"
        presetSystemIds={presetSystemId ? [presetSystemId] : []}
      />
    );
  }

  if (maintenanceRead.state === "loading") {
    return (
      <PageLayout title="Edit maintenance" loading>
        <div />
      </PageLayout>
    );
  }
  if (maintenanceRead.state === "error") {
    return (
      <PageLayout title="Edit maintenance">
        <QueryErrorState
          error={maintenanceRead.error}
          resource="the maintenance"
          onRetry={() => void maintenanceRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (maintenanceRead.state === "denied") {
    return (
      <PageLayout title="Edit maintenance" allowed={false}>
        <div />
      </PageLayout>
    );
  }
  if (!maintenance) {
    return (
      <PageLayout title="Maintenance not found">
        <EmptyState
          icon={<CalendarClock className="size-10" />}
          title="Maintenance not found"
          description="It may have been deleted."
        />
      </PageLayout>
    );
  }
  return (
    <MaintenanceEditorForm
      key={maintenance.id}
      mode="edit"
      maintenance={maintenance}
    />
  );
};

function MaintenanceEditorForm({
  mode,
  maintenance,
  presetSystemIds = [],
}: {
  mode: Mode;
  maintenance?: MaintenanceWithSystems;
  presetSystemIds?: string[];
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const client = usePluginClient(MaintenanceApi);
  const accessApi = useApi(accessApiRef);
  // The description is authored markdown like an update message, so it gets
  // the same `#` picker for another incident or maintenance.
  const { onMentionSearch } = useMentions();
  const startLabelId = useId();
  const endLabelId = useId();
  const durationId = useId();

  // The baseline is the saved maintenance, or the create defaults (including
  // a pre-selected system), so an untouched form is never "dirty".
  const [baseline] = useState<MaintenanceDraft>(() =>
    maintenance
      ? draftFromMaintenance({ maintenance })
      : newMaintenanceDraft({ now: new Date(), systemIds: presetSystemIds }),
  );
  const [draft, setDraft] = useState<MaintenanceDraft>(baseline);
  const update = (patch: Partial<MaintenanceDraft>) =>
    setDraft((previous) => ({ ...previous, ...patch }));

  // Inline errors show once a field was touched or Save was pressed; the save
  // bar lists every blocker from the start.
  const [touched, setTouched] = useState<
    Partial<Record<MaintenanceFormField, boolean>>
  >({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);
  const markTouched = (field: MaintenanceFormField) =>
    setTouched((previous) => ({ ...previous, [field]: true }));

  const { allowed: allowGlobal } = accessApi.useAccess(
    maintenanceAccess.maintenance.manage,
  );
  // Systems offered in the picker (server-side, caller-scoped): every system
  // the caller can see for a global maintenance manager, otherwise only the
  // systems the caller manages, which is what the backend accepts. Systems
  // already attached stay visible ("No longer accessible" when unmanaged).
  const systemPickAction = allowGlobal ? "read" : "manage";

  const createMutation = client.createMaintenance.useGatedMutation({
    toast: { ok: "Maintenance scheduled", fail: "Failed to schedule maintenance" },
    onSuccess: (created) => {
      guard.markSaved();
      void navigate(detailPath(created.id), { replace: true });
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) setOwnerTeamError(inline);
    },
  });
  const updateMutation = client.updateMaintenance.useGatedMutation({
    toast: { ok: "Maintenance updated", fail: "Failed to update maintenance" },
    gateInput: { id: maintenance?.id ?? "" },
    onSuccess: () => {
      guard.markSaved();
      if (maintenance) void navigate(detailPath(maintenance.id));
    },
  });
  const gate = mode === "create" ? createMutation : updateMutation;

  const fieldErrors = deriveMaintenanceFieldErrors({
    title: draft.title,
    selectedSystemCount: draft.systemIds.length,
    startAt: draft.startAt,
    endAt: draft.endAt,
  });
  const issues = maintenanceEditorIssues({ errors: fieldErrors });
  const showError = (field: MaintenanceFormField): string | undefined =>
    touched[field] || submitAttempted ? fieldErrors[field] : undefined;

  const sections = mode === "create" ? CREATE_SECTIONS : EDIT_SECTIONS;
  const editor = useEditorSections<MaintenanceSectionId>({
    prefix: "mt",
    sections,
    issues,
  });

  const dirty = isMaintenanceDraftDirty({ draft, baseline });
  const guard = useUnsavedChangesGuard({
    dirty,
    prompt: {
      title: "Discard changes?",
      description:
        "You have unsaved changes. If you leave now, they will be lost.",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
      variant: "warning",
    },
  });

  const saving = createMutation.isPending || updateMutation.isPending;

  const save = () => {
    if (saving) return;
    setSubmitAttempted(true);
    setOwnerTeamError(null);
    const first = issues[0];
    if (first) {
      editor.jumpTo(first.anchor);
      return;
    }
    // Re-narrow for the payload; no blockers means both dates are set.
    if (!draft.startAt || !draft.endAt) return;
    if (maintenance) {
      updateMutation.mutate({
        id: maintenance.id,
        title: draft.title.trim(),
        description: draft.description || undefined,
        suppressNotifications: draft.suppressNotifications,
        startAt: draft.startAt,
        endAt: draft.endAt,
        systemIds: draft.systemIds,
      });
      return;
    }
    createMutation.mutate({
      title: draft.title.trim(),
      description: draft.description,
      suppressNotifications: draft.suppressNotifications,
      startAt: draft.startAt,
      endAt: draft.endAt,
      systemIds: draft.systemIds,
      teamId: draft.ownerTeamId ?? undefined,
    });
  };
  useSaveShortcut({ onSave: save, enabled: gate.allowed });

  const discard = () => {
    setDraft(baseline);
    setTouched({});
    setSubmitAttempted(false);
    setOwnerTeamError(null);
  };

  // Back where the user came from (a system page, the list, the detail page);
  // a deep link without history goes to the window or the list.
  const cancel = async () => {
    if (!(await guard.confirmDiscard())) return;
    // Already confirmed: the navigation must not ask again.
    guard.markSaved();
    if (location.key !== "default") {
      void navigate(-1);
      return;
    }
    void navigate(
      maintenance
        ? detailPath(maintenance.id)
        : resolveRoute(maintenanceRoutes.routes.overview),
    );
  };

  const now = new Date();
  const windowText = describeMaintenanceWindow({
    startAt: draft.startAt,
    endAt: draft.endAt,
    now,
  });
  const timing = maintenanceWindowTiming({
    startAt: draft.startAt,
    endAt: draft.endAt,
    now,
  });
  const durationMs = windowDurationMs({
    startAt: draft.startAt,
    endAt: draft.endAt,
  });

  // A failed save shows in the page too (not only as a toast). The owning
  // team error already shows on the team picker.
  const saveFailure = createMutation.error ?? updateMutation.error;
  const saveError =
    saveFailure && submitAttempted && !ownerTeamError
      ? extractErrorMessage(saveFailure, "Could not save.")
      : undefined;

  const titleError = showError("title");
  const startError = showError("startAt");
  const endError = showError("endAt");
  const systemsError = showError("systems");
  const systemCount = draft.systemIds.length;

  return (
    <PageLayout
      title={mode === "create" ? "Schedule maintenance" : "Edit maintenance"}
      subtitle={
        mode === "create"
          ? "Plan a window when systems are expected to be down or degraded."
          : maintenance?.title
      }
      maxWidth="full"
      allowed={gate.allowed}
      loading={gate.accessLoading}
    >
      <EditorBody index={editor.indexProps}>
        {maintenance && (
          <p className="text-sm text-muted-foreground">
            Status updates, links and team access are managed on the{" "}
            <Link
              to={detailPath(maintenance.id)}
              className={linkClass}
            >
              maintenance page
            </Link>{" "}
            and apply right away.
          </p>
        )}

        <EditorSection
          {...editor.sectionProps("what")}
          description="A short title, and details for the people affected."
          summary={draft.title.trim() || "No title yet"}
        >
          <div className="grid gap-2">
            <Label htmlFor={maintenanceFieldAnchors.title} required>
              Title
            </Label>
            <Input
              id={maintenanceFieldAnchors.title}
              value={draft.title}
              onChange={(event) => update({ title: event.target.value })}
              onBlur={() => markTouched("title")}
              placeholder="Database upgrade"
              autoFocus={mode === "create"}
              aria-invalid={titleError ? true : undefined}
              aria-describedby={titleError ? "mt-title-error" : undefined}
            />
            <FormError id="mt-title-error">{titleError}</FormError>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="mt-description">Description</Label>
            <MarkdownEditor
              id="mt-description"
              value={draft.description}
              onChange={(description) => update({ description })}
              onMentionSearch={onMentionSearch}
              placeholder="What changes, and what users may notice"
              rows={4}
            />
            <p className="text-xs text-muted-foreground">
              Markdown supported. Type <code>#</code> to link another incident
              or maintenance.
            </p>
          </div>
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("when")}
          description="Pick the start and how long it lasts. Moving the start keeps the duration."
          summary={windowText ?? "No valid window yet"}
        >
          <FormGrid>
            <FormRow
              label="Start"
              labelId={startLabelId}
              required
              error={startError}
              errorId="mt-start-error"
            >
              <div
                id={maintenanceFieldAnchors.startAt}
                className="flex flex-wrap items-center gap-2"
                role="group"
                aria-labelledby={startLabelId}
                aria-describedby={startError ? "mt-start-error" : undefined}
              >
                <DateTimePicker
                  value={draft.startAt ?? null}
                  onChange={(date) => {
                    markTouched("startAt");
                    // Rescheduling keeps the window's length.
                    update(
                      moveWindowStart({
                        startAt: draft.startAt,
                        endAt: draft.endAt,
                        nextStart: date ?? undefined,
                      }),
                    );
                  }}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    markTouched("startAt");
                    update(
                      moveWindowStart({
                        startAt: draft.startAt,
                        endAt: draft.endAt,
                        nextStart: new Date(),
                      }),
                    );
                  }}
                >
                  Start now
                </Button>
              </div>
            </FormRow>
            <FormRow
              label="End"
              labelId={endLabelId}
              required
              help="Set by the duration, or pick an exact end."
              error={endError}
              errorId="mt-end-error"
            >
              <div
                id={maintenanceFieldAnchors.endAt}
                role="group"
                aria-labelledby={endLabelId}
                aria-describedby={endError ? "mt-end-error" : undefined}
              >
                <DateTimePicker
                  value={draft.endAt ?? null}
                  onChange={(date) => {
                    markTouched("endAt");
                    update({ endAt: date ?? undefined });
                  }}
                  minDate={draft.startAt}
                />
              </div>
            </FormRow>
            <FormRow label="Duration" htmlFor={durationId}>
              <DurationInput
                id={durationId}
                storedAs="ms"
                value={durationMs}
                onChange={(nextMs) => {
                  markTouched("endAt");
                  const nextEnd = endAtForDuration({
                    startAt: draft.startAt,
                    durationMs: nextMs,
                  });
                  if (nextEnd) update({ endAt: nextEnd });
                }}
                presets={DURATION_PRESETS}
                min="1m"
                max="365d"
                unitAriaLabel="Duration unit"
              />
            </FormRow>
          </FormGrid>
          {windowText && (
            <Panel
              tone="inset"
              padding="sm"
              className="px-3 text-sm"
              aria-live="polite"
              data-testid="maintenance-window-preview"
            >
              <p className="font-medium">{windowText}</p>
              {timing === "running" && (
                <p className="text-xs text-muted-foreground">
                  Already started: the systems show as under maintenance as
                  soon as you save.
                </p>
              )}
              {timing === "ended" && (
                <p className="text-xs text-muted-foreground">
                  This window is already over.
                </p>
              )}
            </Panel>
          )}
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("systems")}
          description="These systems show as under maintenance while the window runs."
          summary={
            systemCount === 0
              ? "No systems yet"
              : countLabel({ count: systemCount, singular: "system" })
          }
        >
          <div className="grid gap-2">
            <Label htmlFor={maintenanceFieldAnchors.systems} required>
              Systems
            </Label>
            <ScopedResourcePicker
              id={maintenanceFieldAnchors.systems}
              resourceType={catalogResourceTypes.system}
              action={systemPickAction}
              noun="system"
              multiple
              value={draft.systemIds}
              onChange={(ids) => {
                markTouched("systems");
                update({ systemIds: ids });
              }}
              invalid={Boolean(systemsError)}
              aria-describedby={systemsError ? "mt-systems-error" : undefined}
            />
            <FormError id="mt-systems-error">{systemsError}</FormError>
          </div>
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("notifications")}
          description="Checks keep running during the window. Choose whether their alerts still go out."
          summary={
            draft.suppressNotifications
              ? "Health notifications held back"
              : "Notifications sent as usual"
          }
        >
          <div className="flex items-start gap-3">
            <Toggle
              id="mt-suppress-notifications"
              checked={draft.suppressNotifications}
              onCheckedChange={(suppressNotifications) =>
                update({ suppressNotifications })
              }
            />
            <div>
              <Label htmlFor="mt-suppress-notifications">
                Suppress notifications
              </Label>
              <p className="mt-1 text-xs text-muted-foreground">
                Don&apos;t send alerts about these systems while the window runs
                (health changes and effects on systems that depend on them).
              </p>
            </div>
          </div>
        </EditorSection>

        {mode === "create" && (
          <EditorSection
            {...editor.sectionProps("ownership")}
            description="Teams that manage the affected systems manage this window too. Add an owning team if another team should."
            summary={draft.ownerTeamId ? "Owning team picked" : "No owning team"}
          >
            <TeamOwnershipPicker
              value={draft.ownerTeamId}
              onChange={(ownerTeamId) => {
                update({ ownerTeamId });
                setOwnerTeamError(null);
              }}
              allowGlobal
              label="Owning team (optional)"
              error={ownerTeamError}
              parentResourceType={catalogResourceTypes.system}
              parentResourceIds={draft.systemIds}
            />
          </EditorSection>
        )}

        <FormError>{saveError}</FormError>

        <EditorSaveBar
          mode={mode}
          createLabel="Schedule maintenance"
          saveLabel="Save changes"
          summary={maintenanceSaveSummary({ mode, draft, now })}
          issues={issues}
          dirty={dirty}
          saving={saving}
          onSave={save}
          onDiscard={discard}
          onCancel={() => void cancel()}
          onJump={editor.jumpTo}
        />
      </EditorBody>
    </PageLayout>
  );
}

export const MaintenanceEditorPage = wrapInSuspense(
  MaintenanceEditorPageContent,
);
