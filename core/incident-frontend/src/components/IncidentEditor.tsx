import React, { useState, useEffect } from "react";
import { Link } from "react-router";
import {
  usePluginClient,
  useApi,
  useQueryClient,
  accessApiRef,
  useMentions,
} from "@checkstack/frontend-api";
import { extractErrorMessage, resolveRoute } from "@checkstack/common";
import { presentIncidentHealthOverride } from "../utils/badges.logic";
import { IncidentApi } from "../api";
import type {
  IncidentWithSystems,
  IncidentSeverity,
  IncidentHealthOverride,
} from "@checkstack/incident-common";
import {
  IncidentHealthOverrideEnum,
  IncidentSeverityEnum,
  incidentAccess,
  incidentRoutes,
  incidentSeverityLabel,
} from "@checkstack/incident-common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  Button,
  Input,
  Label,
  MarkdownEditor,
  Checkbox,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  FormError,
  useUnsavedChangesGuard,
} from "@checkstack/ui";
import {
  ScopedResourcePicker,
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import {
  isCreateDraftDirty,
  deriveIncidentFieldErrors,
  type IncidentFieldKey,
} from "../utils/incident.logic";

/**
 * A draft to open the CREATE editor with (ignored when editing): a system's
 * "Declare incident" pre-selects the system; "Open incident" on a problem
 * pre-fills title, severity and systems and links the problem on create.
 */
export interface IncidentEditorPreset {
  title?: string;
  severity?: IncidentSeverity;
  systemIds?: string[];
  /**
   * Problems the incident is opened from. The server checks the caller can
   * read each, links them and names them only in an INTERNAL update.
   */
  fromProblemIds?: string[];
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  incident?: IncidentWithSystems;
  onSave: () => void;
  /** Called with the new incident after a create succeeded. */
  onCreated?: (incident: IncidentWithSystems) => void;
  /** The draft for CREATE mode. See {@link IncidentEditorPreset}. */
  preset?: IncidentEditorPreset;
}

export const IncidentEditor: React.FC<Props> = ({
  open,
  onOpenChange,
  incident,
  onSave,
  onCreated,
  preset,
}) => {
  const incidentClient = usePluginClient(IncidentApi);
  const accessApi = useApi(accessApiRef);
  const queryClient = useQueryClient();
  // The description is authored markdown exactly like an update message, so it
  // gets the same `#` picker. Its mentions were already RESOLVED on the detail
  // page (the description is one of the documents fed to `useMentionResolution`)
  // - only the authoring half was missing, so a reference could be read there
  // but never written here.
  const { onMentionSearch } = useMentions();

  // An incident's health override feeds healthcheck's derived system health, a
  // DIFFERENT plugin's data, so its queries must be invalidated explicitly on
  // success (the mutation auto-invalidates only the incident plugin). See the
  // frontend query-invalidation rule (Pillar 2).
  const invalidateSystemHealth = () => {
    void queryClient.invalidateQueries({ queryKey: [["healthcheck"]] });
  };

  // Creating needs the Respond (operate) rule; editing an existing incident
  // needs Manage. Either global rule lets the picker offer every system.
  const { allowed: allowGlobal } = accessApi.useAccess(
    incident ? incidentAccess.incident.manage : incidentAccess.incident.operate,
  );

  // Owning-team selection — create mode only
  const [ownerTeamId, setOwnerTeamId] = useState<string | null>(null);
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);

  // Incident fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState<IncidentSeverity>("major");
  // Optional health override forced onto the affected systems. "none" is the
  // sentinel for "do not touch derived health" (mapped to `null` on submit).
  const [healthOverride, setHealthOverride] = useState<
    IncidentHealthOverride | "none"
  >("none");
  const [selectedSystemIds, setSelectedSystemIds] = useState<Set<string>>(
    new Set(),
  );
  const [suppressNotifications, setSuppressNotifications] = useState(false);

  // Systems offered in the picker (server-side, caller-scoped): every system
  // the caller can see for a global incident manager, otherwise only systems
  // the caller manages. The backend requires manage on EVERY referenced system
  // otherwise, so the picker offers exactly what the save accepts. Systems
  // already attached stay visible ("No longer accessible" when unmanaged).
  // The same picker renders the automation "create incident" action's systems.
  const systemPickAction = allowGlobal ? "read" : "manage";

  // Inline validation: a per-field error map is the single source of truth for
  // both the inline FormError messages and submit-validity. Errors are only
  // revealed for fields the user has touched (or after a submit attempt) so the
  // form does not nag while it is still being filled in.
  const [touched, setTouched] = useState<Partial<Record<IncidentFieldKey, boolean>>>(
    {},
  );
  const [submitAttempted, setSubmitAttempted] = useState(false);

  // Dirty tracking for the unsaved-changes guard. We snapshot the editor's
  // fields and compare against the live values; the snapshot is reset whenever
  // the dialog (re)opens for a given incident.

  // Mutations
  const fromProblemIds = incident ? [] : (preset?.fromProblemIds ?? []);
  const createMutation = incidentClient.createIncident.useMutation({
    toast: { ok: "Incident reported", fail: "Failed to report incident" },
    onSuccess: (created) => {
      // Saved: no "Discard changes?" on the close or on opening the new
      // incident (UX re-check N2).
      guard.markSaved();
      invalidateSystemHealth();
      // Linked problems show the incident: refresh the problems plugin too.
      if (fromProblemIds.length > 0) {
        void queryClient.invalidateQueries({ queryKey: [["problems"]] });
      }
      onSave();
      onCreated?.(created);
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) {
        setOwnerTeamError(inline);
        return;
      }
    },
  });

  const updateMutation = incidentClient.updateIncident.useMutation({
    toast: { ok: "Incident updated", fail: "Failed to update incident" },
    onSuccess: () => {
      guard.markSaved();
      invalidateSystemHealth();
      onSave();
    },
  });

  // Reset form when incident changes
  useEffect(() => {
    setTouched({});
    setSubmitAttempted(false);
    if (incident) {
      setTitle(incident.title);
      setDescription(incident.description ?? "");
      setSeverity(incident.severity);
      setHealthOverride(incident.healthOverride ?? "none");
      setSelectedSystemIds(new Set(incident.systemIds));
      setSuppressNotifications(incident.suppressNotifications);
    } else {
      setTitle(preset?.title ?? "");
      setDescription("");
      setSeverity(preset?.severity ?? "major");
      setHealthOverride("none");
      setSelectedSystemIds(new Set(preset?.systemIds));
      setSuppressNotifications(false);
      setOwnerTeamId(null);
      setOwnerTeamError(null);
    }
  }, [incident, open, preset]);

  // Per-field error map (single source of truth for inline errors + validity).
  const fieldErrors = deriveIncidentFieldErrors({
    title,
    selectedSystemCount: selectedSystemIds.size,
  });
  const showError = (field: IncidentFieldKey): string | undefined =>
    touched[field] || submitAttempted ? fieldErrors[field] : undefined;

  // Dirty tracking: compare the live editor fields against the incident's
  // persisted values (or the create-mode defaults). Status updates, hotlinks
  // and team access are self-persisting on the detail page, so they are not
  // part of this dialog's "unsaved" surface.
  const isDirty = (() => {
    // In create mode the baseline is whatever was PRE-SELECTED (e.g. opened
    // from a system's "Report incident"), not an empty set - otherwise the form
    // counts as dirty the moment it opens and closing it nags to discard.
    const initialSystemIds = incident
      ? incident.systemIds.toSorted()
      : [...(preset?.systemIds ?? [])].toSorted();
    const currentSystemIds = [...selectedSystemIds].toSorted();
    const systemsChanged =
      initialSystemIds.length !== currentSystemIds.length ||
      initialSystemIds.some((id, i) => id !== currentSystemIds[i]);
    if (incident) {
      return (
        title !== incident.title ||
        description !== (incident.description ?? "") ||
        severity !== incident.severity ||
        healthOverride !== (incident.healthOverride ?? "none") ||
        suppressNotifications !== incident.suppressNotifications ||
        systemsChanged
      );
    }
    return isCreateDraftDirty({
      preset,
      draft: {
        title,
        description,
        severity,
        healthOverride,
        suppressNotifications,
        systemIds: [...selectedSystemIds],
        ownerTeamId,
      },
    });
  })();

  const guard = useUnsavedChangesGuard({
    dirty: isDirty && open,
    prompt: {
      title: "Discard changes?",
      description:
        "You have unsaved changes. Are you sure you want to discard them?",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
      variant: "warning",
    },
  });

  // Close the dialog, guarding against discarding unsaved edits: a dirty form
  // asks for confirmation first.
  const requestClose = async () => {
    if (await guard.confirmDiscard()) onOpenChange(false);
  };

  const handleSystemChange = (ids: string[]) => {
    setTouched((prev) => ({ ...prev, systems: true }));
    setSelectedSystemIds(new Set(ids));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setOwnerTeamError(null);
    setSubmitAttempted(true);
    if (Object.keys(fieldErrors).length > 0) {
      return;
    }

    if (incident) {
      updateMutation.mutate({
        id: incident.id,
        title,
        description: description || undefined,
        severity,
        healthOverride: healthOverride === "none" ? null : healthOverride,
        suppressNotifications,
        systemIds: [...selectedSystemIds],
      });
    } else {
      createMutation.mutate({
        title,
        description,
        severity,
        healthOverride: healthOverride === "none" ? null : healthOverride,
        suppressNotifications,
        systemIds: [...selectedSystemIds],
        teamId: ownerTeamId ?? undefined,
        fromProblemIds: fromProblemIds.length > 0 ? fromProblemIds : undefined,
      });
    }
  };

  const saving = createMutation.isPending || updateMutation.isPending;
  // A failed save is shown in the form (not only as a toast). The owning-team
  // error is already shown on the team picker, so it is not repeated here.
  const saveFailure = createMutation.error ?? updateMutation.error;
  const saveError =
    saveFailure && submitAttempted && !ownerTeamError
      ? extractErrorMessage(saveFailure, "Could not save.")
      : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          requestClose();
          return;
        }
        onOpenChange(true);
      }}
    >
      <DialogContent size="lg">
        <form onSubmit={handleSubmit}>
        <DialogHeader>
          <DialogTitle>
            {incident ? "Edit incident" : "Report incident"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {incident
              ? "Modify the details for this incident report"
              : "Report a new incident affecting your systems"}
          </DialogDescription>
        </DialogHeader>
        {fromProblemIds.length > 0 && (
          <p className="text-sm text-muted-foreground">
            The problem is linked to the new incident and named in an internal
            update. The title and public updates stay about the affected
            systems, so status-page readers never see check details.
          </p>
        )}

        <div className="grid gap-6 py-4">
          {/* Basic Info Section */}
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="title" required>
                Title
              </Label>
              <Input
                id="title"
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, title: true }))}
                placeholder="API degradation affecting users"
                aria-invalid={Boolean(showError("title"))}
                aria-describedby={
                  showError("title") ? "title-error" : undefined
                }
              />
              <FormError id="title-error" className="text-xs">
                {showError("title")}
              </FormError>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="description">Description</Label>
              <MarkdownEditor
                id="description"
                value={description}
                onChange={setDescription}
                onMentionSearch={onMentionSearch}
                placeholder="Details about the incident..."
                rows={3}
              />
              <p className="text-xs text-muted-foreground">
                Markdown supported, and <code>#</code> links another incident or
                maintenance.
              </p>
            </div>

            <div className="grid gap-2">
              <Label id="severity-label" required>
                Severity
              </Label>
              <Select
                value={severity}
                onValueChange={(v) => {
                  const parsed = IncidentSeverityEnum.safeParse(v);
                  if (parsed.success) setSeverity(parsed.data);
                }}
              >
                <SelectTrigger aria-labelledby="severity-label">
                  <SelectValue placeholder="Select severity" />
                </SelectTrigger>
                <SelectContent>
                  {IncidentSeverityEnum.options.map((option) => (
                    <SelectItem key={option} value={option}>
                      {incidentSeverityLabel({ severity: option })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="incident-systems" required>
                Affected systems
              </Label>
              <ScopedResourcePicker
                id="incident-systems"
                resourceType={catalogResourceTypes.system}
                action={systemPickAction}
                noun="system"
                multiple
                value={[...selectedSystemIds]}
                onChange={handleSystemChange}
                invalid={Boolean(showError("systems"))}
                aria-describedby={
                  showError("systems") ? "systems-error" : undefined
                }
              />
              <FormError id="systems-error" className="text-xs">
                {showError("systems")}
              </FormError>
            </div>

            {/* Health override — optionally force the affected systems' health */}
            <div className="grid gap-2">
              <Label id="health-override-label">Override system health</Label>
              <Select
                value={healthOverride}
                onValueChange={(v) => {
                  const parsed = IncidentHealthOverrideEnum.safeParse(v);
                  setHealthOverride(parsed.success ? parsed.data : "none");
                }}
              >
                <SelectTrigger aria-labelledby="health-override-label">
                  <SelectValue placeholder="No override" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No override</SelectItem>
                  <SelectItem value="degraded">
                    {presentIncidentHealthOverride("degraded").label}
                  </SelectItem>
                  <SelectItem value="unhealthy">
                    {presentIncidentHealthOverride("unhealthy").label}
                  </SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Forces the affected systems to this health status on every
                surface (status pages, dashboards, dependency map) while this
                incident is active, then lifts automatically when it is
                resolved. A health check reporting a worse status still wins.
                Use this for issues no automated check can detect.
              </p>
            </div>

            {/* Notification Suppression Toggle */}
            <div className="border rounded-md p-4 bg-surface-inset">
              <div
                className="flex items-center gap-3 cursor-pointer"
                onClick={() => setSuppressNotifications(!suppressNotifications)}
              >
                <Checkbox
                  id="suppress-notifications"
                  checked={suppressNotifications}
                />
                <div className="flex-1">
                  <Label
                    htmlFor="suppress-notifications"
                    className="cursor-pointer font-medium"
                  >
                    Suppress notifications
                  </Label>
                  <p className="text-xs text-muted-foreground mt-1">
                    When enabled, health status change notifications and
                    downstream dependency impact notifications will not be sent
                    for affected systems while this incident is active.
                  </p>
                </div>
              </div>
            </div>

            {/* Owning team — create mode only */}
            {!incident && (
              <TeamOwnershipPicker
                value={ownerTeamId}
                onChange={(id) => {
                  setOwnerTeamId(id);
                  setOwnerTeamError(null);
                }}
                allowGlobal={allowGlobal}
                error={ownerTeamError}
                parentResourceType="catalog.system"
                parentResourceIds={[...selectedSystemIds]}
              />
            )}
          </div>

          {/* Editing this incident's status updates, hotlinks and team access is
              done on its detail page — the living data lives there, not in this
              deferred-save form. */}
          {incident && (
            <p className="border-t pt-4 text-xs text-muted-foreground">
              Status updates, hotlinks and team access are managed on the{" "}
              <Link
                to={resolveRoute(incidentRoutes.routes.detail, {
                  incidentId: incident.id,
                })}
                onClick={() => onOpenChange(false)}
                className="text-primary underline underline-offset-2 hover:no-underline"
              >
                incident's detail page
              </Link>
              .
            </p>
          )}
        </div>

        <FormError>{saveError}</FormError>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={requestClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving..." : incident ? "Save changes" : "Report incident"}
          </Button>
        </DialogFooter>
        </form>
      </DialogContent>

    </Dialog>
  );
};
