import React, { useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import {
  accessApiRef,
  useApi,
  useBreadcrumbLabel,
  useMentions,
  usePluginClient,
  useQueryClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { extractErrorMessage, resolveRoute } from "@checkstack/common";
import {
  IncidentSeverityEnum,
  incidentAccess,
  incidentRoutes,
  incidentSeverityLabel,
  type IncidentSeverity,
} from "@checkstack/incident-common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Checkbox,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  FormError,
  Input,
  Label,
  MarkdownEditor,
  PageLayout,
  QueryErrorState,
  SegmentedControl,
  useConfirm,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
  type SegmentedControlOption,
} from "@checkstack/ui";
import {
  ScopedResourcePicker,
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import { LinkHorizontal} from "lucide-react";
import { IncidentApi } from "../api";
import { incidentSeverityRank } from "../utils/badges";
import { presentIncidentHealthOverride } from "../utils/badges.logic";
import {
  INCIDENT_EDITOR_ANCHORS,
  createDraftFromPreset,
  createIncidentInput,
  editDraftFromIncident,
  incidentEditorIssues,
  incidentSaveSummary,
  isIncidentDraftDirty,
  parseHealthChoice,
  readIncidentCreatePreset,
  systemsSectionSummary,
  updateIncidentInput,
  type IncidentCreatePreset,
  type IncidentDraft,
  type IncidentEditorSectionId,
  type IncidentHealthChoice,
} from "./incidentEditor.logic";

/**
 * The full-page incident editor: `/incidents/new` reports one (optionally
 * pre-filled from the URL by a system's "Declare incident" or a problem's
 * "Open incident"), `/incidents/:incidentId/edit` changes one. One scrolling
 * page, sections in the order a responder decides them, one Save.
 *
 * Status updates, hotlinks and team access are living data that save as you
 * go on the incident page; this editor holds only the deferred-save fields.
 */
const IncidentEditorPageContent: React.FC = () => {
  const { incidentId } = useParams<{ incidentId: string }>();
  return incidentId ? <EditIncident incidentId={incidentId} /> : <CreateIncident />;
};

export const IncidentEditorPage = wrapInSuspense(IncidentEditorPageContent);

function CreateIncident() {
  const [searchParams] = useSearchParams();
  const search = searchParams.toString();
  // Re-seed only when the prefill itself changes (a new deep link).
  const preset = useMemo(
    () => readIncidentCreatePreset({ searchParams: new URLSearchParams(search) }),
    [search],
  );
  return <IncidentEditorForm key={search} mode="create" preset={preset} />;
}

function EditIncident({ incidentId }: { incidentId: string }) {
  const incidentClient = usePluginClient(IncidentApi);
  // Seeds the draft once: `gcTime: 0` so reopening the editor never shows a
  // cached pre-save copy (frontend query-invalidation rule).
  const read = incidentClient.getIncident.useGatedQuery({ id: incidentId }, { gcTime: 0 });
  const incident = read.state === "ready" ? read.data : undefined;
  useBreadcrumbLabel({ routeId: incidentRoutes.routes.detail.id, label: incident?.title });

  if (read.state === "loading" || read.state === "idle") {
    return (
      <PageLayout title="Edit incident" loading>
        <div />
      </PageLayout>
    );
  }
  if (read.state === "denied") {
    return (
      <PageLayout title="Edit incident" allowed={false}>
        <div />
      </PageLayout>
    );
  }
  if (read.state === "error") {
    return (
      <PageLayout title="Edit incident">
        <QueryErrorState error={read.error} onRetry={() => void read.refetch()} resource="incident" />
      </PageLayout>
    );
  }
  if (!incident) {
    return (
      <PageLayout title="Incident not found" subtitle="The incident could not be found.">
        <p className="py-12 text-center text-muted-foreground">It may have been deleted.</p>
      </PageLayout>
    );
  }
  return (
    <IncidentEditorForm
      key={incident.id}
      mode="edit"
      incidentId={incident.id}
      initial={editDraftFromIncident({ incident })}
    />
  );
}

const SECTIONS_CREATE = [
  { id: "what", title: "What happened" },
  { id: "systems", title: "Affected systems" },
  { id: "notifications", title: "Notifications" },
  { id: "ownership", title: "Ownership" },
] as const satisfies ReadonlyArray<{ id: IncidentEditorSectionId; title: string }>;
const SECTIONS_EDIT = SECTIONS_CREATE.filter((section) => section.id !== "ownership");

/** Least to most severe, so the control reads as a scale. */
const SEVERITY_OPTIONS: SegmentedControlOption<IncidentSeverity>[] = IncidentSeverityEnum.options
  .toSorted((a, b) => incidentSeverityRank[b] - incidentSeverityRank[a])
  .map((severity) => ({ value: severity, label: incidentSeverityLabel({ severity }) }));

const HEALTH_OPTIONS: SegmentedControlOption<IncidentHealthChoice>[] = [
  { value: "none", label: "As measured" },
  { value: "degraded", label: presentIncidentHealthOverride("degraded").label },
  { value: "unhealthy", label: presentIncidentHealthOverride("unhealthy").label },
];

const detailHref = (id: string) => resolveRoute(incidentRoutes.routes.detail, { incidentId: id });

type IncidentEditorFormProps =
  | { mode: "create"; preset: IncidentCreatePreset }
  | { mode: "edit"; incidentId: string; initial: IncidentDraft };

function IncidentEditorForm(props: IncidentEditorFormProps) {
  const { mode } = props;
  const incidentId = props.mode === "edit" ? props.incidentId : undefined;
  const incidentClient = usePluginClient(IncidentApi);
  const accessApi = useApi(accessApiRef);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const confirm = useConfirm();
  // The description is authored markdown like an update message, so it gets
  // the same `#` mention picker.
  const { onMentionSearch } = useMentions();

  const [baseline] = useState<IncidentDraft>(() =>
    props.mode === "edit" ? props.initial : createDraftFromPreset({ preset: props.preset }),
  );
  const fromProblemIds = props.mode === "create" ? (props.preset.fromProblemIds ?? []) : [];
  const [draft, setDraft] = useState<IncidentDraft>(baseline);
  const [touched, setTouched] = useState<{ title?: boolean; systems?: boolean }>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);
  const update = (patch: Partial<IncidentDraft>) => setDraft((current) => ({ ...current, ...patch }));

  // Creating needs Respond (operate); editing needs Manage. Either GLOBAL rule
  // lets the picker offer every system; otherwise only systems the caller
  // manages (the backend requires manage on each referenced system).
  const { allowed: allowGlobal } = accessApi.useAccess(
    mode === "edit" ? incidentAccess.incident.manage : incidentAccess.incident.operate,
  );
  const systemPickAction = allowGlobal ? "read" : "manage";

  const dirty = isIncidentDraftDirty({ baseline, draft });
  const guard = useUnsavedChangesGuard({
    dirty,
    prompt: {
      title: "Discard changes?",
      description: "You have unsaved changes. Are you sure you want to discard them?",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
      variant: "warning",
    },
  });

  // An override feeds healthcheck's derived system health (another plugin's
  // data), so it is invalidated explicitly; linked problems show the incident.
  const invalidateOtherPlugins = () => {
    void queryClient.invalidateQueries({ queryKey: [["healthcheck"]] });
    if (fromProblemIds.length > 0) {
      void queryClient.invalidateQueries({ queryKey: [["problems"]] });
    }
  };

  const createMutation = incidentClient.createIncident.useGatedMutation({
    toast: { ok: "Incident reported", fail: "Failed to report incident" },
    onSuccess: (created) => {
      // Saved: no "Discard changes?" on the way to the new incident.
      guard.markSaved();
      invalidateOtherPlugins();
      // Updates are posted on the incident itself, so a new one opens there.
      // Replace: Back from the incident goes where the user came from, not to
      // an empty form.
      void navigate(detailHref(created.id), { replace: true });
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) setOwnerTeamError(inline);
    },
  });
  const updateMutation = incidentClient.updateIncident.useGatedMutation({
    gateInput: { id: incidentId ?? "" },
    toast: { ok: "Incident updated", fail: "Failed to update incident" },
    onSuccess: () => {
      guard.markSaved();
      invalidateOtherPlugins();
      if (incidentId) void navigate(detailHref(incidentId));
    },
  });
  const mutation = mode === "edit" ? updateMutation : createMutation;

  const issues = incidentEditorIssues({ draft });
  const sections = mode === "edit" ? SECTIONS_EDIT : SECTIONS_CREATE;
  const editor = useEditorSections<IncidentEditorSectionId>({ prefix: "incident", sections, issues });
  const showError = (field: "title" | "systems"): string | undefined => {
    if (!touched[field] && !submitAttempted) return undefined;
    return issues.find((issue) => issue.anchor === INCIDENT_EDITOR_ANCHORS[field])?.message;
  };

  const save = () => {
    setSubmitAttempted(true);
    setOwnerTeamError(null);
    const first = issues[0];
    if (first) {
      editor.jumpTo(first.anchor);
      return;
    }
    if (mode === "edit" && incidentId) {
      updateMutation.mutate(updateIncidentInput({ id: incidentId, draft }));
    } else {
      createMutation.mutate(createIncidentInput({ draft, fromProblemIds }));
    }
  };
  useSaveShortcut({ onSave: save });

  const discard = async () => {
    const ok = await confirm({
      title: "Discard your changes?",
      description: "Everything you changed since you opened the editor is lost.",
      confirmLabel: "Discard changes",
      variant: "warning",
    });
    if (!ok) return;
    setDraft(baseline);
    setTouched({});
    setSubmitAttempted(false);
    setOwnerTeamError(null);
  };

  // Back where the user came from (the list, a system, a problem); a direct
  // visit falls back to the incident or the list. Ask before dropping unsaved
  // changes here: the navigation guard does not see a history POP.
  const leave = async () => {
    if (!(await guard.confirmDiscard())) return;
    // Already confirmed: the navigation must not ask again.
    guard.markSaved();
    if (location.key !== "default") {
      void navigate(-1);
      return;
    }
    void navigate(incidentId ? detailHref(incidentId) : resolveRoute(incidentRoutes.routes.overview));
  };

  const saveFailure = mutation.error;
  const saveError =
    saveFailure && submitAttempted && !ownerTeamError
      ? extractErrorMessage(saveFailure, "Could not save.")
      : undefined;
  const severityLabel = incidentSeverityLabel({ severity: draft.severity });

  return (
    <PageLayout
      title={mode === "edit" ? "Edit incident" : "Report incident"}
      subtitle={
        mode === "edit"
          ? "Change what happened, which systems it affects and how it alerts."
          : "Record a real, user-visible problem so it shows on status pages and reaches followers."
      }
      maxWidth="full"
      loading={mutation.accessLoading}
      allowed={mutation.allowed}
    >
      <EditorBody index={editor.indexProps}>
        {fromProblemIds.length > 0 && (
          <Alert variant="info">
            <AlertIcon>
              <LinkHorizontal className="h-4 w-4" aria-hidden />
            </AlertIcon>
            <AlertContent>
              <AlertTitle>Opened from a problem</AlertTitle>
              <AlertDescription>
                The problem is linked to the new incident and named in an internal update. The
                title and public updates stay about the affected systems, so status page readers
                never see check details.
              </AlertDescription>
            </AlertContent>
          </Alert>
        )}
        {mode === "edit" && incidentId && (
          <p className="text-sm text-muted-foreground">
            Status updates, hotlinks and team access save as you go on the{" "}
            <Link
              to={detailHref(incidentId)}
              className="text-primary underline underline-offset-2 hover:no-underline"
            >
              incident page
            </Link>
            .
          </p>
        )}

        <EditorSection
          {...editor.sectionProps("what")}
          description="A short title and how bad it is. Readers see these first."
          summary={`${severityLabel}: ${draft.title.trim() || "Untitled"}`}
        >
          <div className="grid gap-2">
            <Label htmlFor={INCIDENT_EDITOR_ANCHORS.title} required>
              Title
            </Label>
            <Input
              id={INCIDENT_EDITOR_ANCHORS.title}
              autoFocus={mode === "create" && !baseline.title}
              value={draft.title}
              onChange={(event) => update({ title: event.target.value })}
              onBlur={() => setTouched((prev) => ({ ...prev, title: true }))}
              placeholder="Checkout API degraded"
              aria-invalid={Boolean(showError("title"))}
              aria-describedby={showError("title") ? "incident-title-error" : undefined}
            />
            <FormError id="incident-title-error" className="text-xs">
              {showError("title")}
            </FormError>
          </div>
          <div className="grid gap-2">
            <Label id="incident-severity-label">Severity</Label>
            <SegmentedControl
              ariaLabel="Severity"
              options={SEVERITY_OPTIONS}
              value={draft.severity}
              onValueChange={(severity) => update({ severity })}
              className="self-start"
            />
            <p className="text-xs text-muted-foreground">
              Sets how the incident is ranked and colored in lists and on status pages.
            </p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="incident-description">Description</Label>
            <MarkdownEditor
              id="incident-description"
              value={draft.description}
              onChange={(description) => update({ description })}
              onMentionSearch={onMentionSearch}
              placeholder="What users notice and what you know so far"
              rows={5}
            />
            <p className="text-xs text-muted-foreground">
              Optional. Markdown supported, and <code>#</code> links another incident or
              maintenance.
            </p>
          </div>
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("systems")}
          description="Where users feel it. The incident shows on these systems and their status pages."
          summary={systemsSectionSummary({
            systemCount: draft.systemIds.length,
            healthOverride: draft.healthOverride,
          })}
        >
          <div className="grid gap-2">
            <Label htmlFor={INCIDENT_EDITOR_ANCHORS.systems} required>
              Affected systems
            </Label>
            <ScopedResourcePicker
              id={INCIDENT_EDITOR_ANCHORS.systems}
              resourceType={catalogResourceTypes.system}
              action={systemPickAction}
              noun="system"
              multiple
              value={draft.systemIds}
              onChange={(systemIds) => {
                setTouched((prev) => ({ ...prev, systems: true }));
                update({ systemIds });
              }}
              invalid={Boolean(showError("systems"))}
              aria-describedby={showError("systems") ? "incident-systems-error" : undefined}
            />
            <FormError id="incident-systems-error" className="text-xs">
              {showError("systems")}
            </FormError>
          </div>
          <div className="grid gap-2">
            <Label id="incident-health-label">System health while open</Label>
            <SegmentedControl
              ariaLabel="System health while open"
              options={HEALTH_OPTIONS}
              value={draft.healthOverride}
              onValueChange={(value) => update({ healthOverride: parseHealthChoice(value) })}
              className="self-start"
            />
            <p className="text-xs text-muted-foreground">
              {draft.healthOverride === "none"
                ? "Health checks decide the systems' status. Override it for issues no check can detect."
                : `The systems show as ${presentIncidentHealthOverride(draft.healthOverride).label.toLowerCase()} on status pages, dashboards and the dependency map until the incident is resolved. A check reporting a worse status still wins.`}
            </p>
          </div>
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("notifications")}
          description="Avoid a flood of alerts for a problem you already know about."
          summary={
            draft.suppressNotifications
              ? "Health notifications paused while open"
              : "Notifications sent as usual"
          }
        >
          <div className="flex items-start gap-3 rounded-md border border-border bg-surface-inset p-4">
            <Checkbox
              id="suppress-notifications"
              checked={draft.suppressNotifications}
              onCheckedChange={(checked) => update({ suppressNotifications: checked === true })}
              className="mt-0.5"
            />
            <div className="grid gap-1">
              <Label htmlFor="suppress-notifications" className="cursor-pointer font-medium">
                Suppress notifications
              </Label>
              <p className="text-xs text-muted-foreground">
                While the incident is open, health status changes and downstream dependency
                impact on the affected systems send no notifications.
              </p>
            </div>
          </div>
        </EditorSection>

        {mode === "create" && (
          <EditorSection
            {...editor.sectionProps("ownership")}
            description="The team that owns the incident can edit and resolve it."
            summary={draft.ownerTeamId ? "Owned by the selected team" : "No owning team"}
          >
            <TeamOwnershipPicker
              value={draft.ownerTeamId}
              onChange={(ownerTeamId) => {
                update({ ownerTeamId });
                setOwnerTeamError(null);
              }}
              allowGlobal={allowGlobal}
              error={ownerTeamError}
              parentResourceType={catalogResourceTypes.system}
              parentResourceIds={draft.systemIds}
            />
          </EditorSection>
        )}

        <FormError>{saveError}</FormError>
        <EditorSaveBar
          mode={mode}
          createLabel="Report incident"
          saveLabel="Save changes"
          summary={incidentSaveSummary({ mode, draft, fromProblemCount: fromProblemIds.length })}
          issues={submitAttempted ? issues : []}
          dirty={dirty}
          saving={mutation.isPending}
          onSave={save}
          onDiscard={() => void discard()}
          onCancel={() => void leave()}
          onJump={editor.jumpTo}
        />
      </EditorBody>
    </PageLayout>
  );
}
