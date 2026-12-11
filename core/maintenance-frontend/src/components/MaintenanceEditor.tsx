import React, { useId, useState, useEffect } from "react";
import { Link } from "react-router";
import {
  usePluginClient,
  useApi,
  accessApiRef,
  useMentions,
} from "@checkstack/frontend-api";
import { extractErrorMessage, resolveRoute } from "@checkstack/common";
import { MaintenanceApi } from "../api";
import type { MaintenanceWithSystems } from "@checkstack/maintenance-common";
import {
  maintenanceAccess,
  maintenanceRoutes,
} from "@checkstack/maintenance-common";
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
  DateTimePicker,
  DurationInput,
  FormError,
  useUnsavedChangesGuard,
} from "@checkstack/ui";
import {
  ScopedResourcePicker,
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import {
  deriveMaintenanceFieldErrors,
  endAtForDuration,
  isMaintenanceFormValid,
  moveWindowStart,
  windowDurationMs,
  type MaintenanceFormField,
} from "./maintenanceEditor.logic";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  maintenance?: MaintenanceWithSystems;
  onSave: () => void;
  /**
   * Called with the new window after a CREATE succeeds (after `onSave`), e.g.
   * to open it. Not called for an update.
   */
  onCreated?: (created: MaintenanceWithSystems) => void;
  /**
   * Systems to pre-select when opening in CREATE mode (no `maintenance`). Lets a
   * caller open the editor already scoped to a system - e.g. "Schedule
   * maintenance" on that system's overview page. Ignored when editing an
   * existing maintenance, whose own systems win.
   */
  presetSystemIds?: string[];
}

export const MaintenanceEditor: React.FC<Props> = ({
  open,
  onOpenChange,
  maintenance,
  onSave,
  onCreated,
  presetSystemIds,
}) => {
  const maintenanceClient = usePluginClient(MaintenanceApi);
  const accessApi = useApi(accessApiRef);
  // The description is authored markdown exactly like an update message, so it
  // gets the same `#` picker. Its mentions were already RESOLVED on the detail
  // page (the description is one of the documents fed to `useMentionResolution`)
  // - only the authoring half was missing, so a reference could be read there
  // but never written here.
  const { onMentionSearch } = useMentions();

  // Stable ids for label/field association (datetime, duration, systems).
  const startLabelId = useId();
  const endLabelId = useId();
  const durationId = useId();
  const systemsId = useId();
  const systemsErrorId = useId();
  const startErrorId = useId();
  const endErrorId = useId();

  // Owning-team picker state (create mode only)
  const [ownerTeamId, setOwnerTeamId] = useState<string | null>(null);
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);
  const { allowed: allowGlobal } = accessApi.useAccess(
    maintenanceAccess.maintenance.manage,
  );

  // Maintenance fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startAt, setStartAt] = useState<Date | undefined>(new Date());
  const [endAt, setEndAt] = useState<Date | undefined>(new Date());
  const [selectedSystemIds, setSelectedSystemIds] = useState<Set<string>>(
    new Set(),
  );
  const [suppressNotifications, setSuppressNotifications] = useState(false);

  // Systems offered in the picker (server-side, caller-scoped): every system
  // the caller can see for a global maintenance manager, otherwise only the
  // systems the caller manages, which is what the backend accepts. Systems
  // already attached stay visible ("No longer accessible" when unmanaged).
  // The same picker renders the automation "create maintenance" action's systems.
  const systemPickAction = allowGlobal ? "read" : "manage";

  // Inline validation: a per-field error map is the single source of truth for
  // both the inline FormError messages and submit-validity. Errors are only
  // revealed for fields the user has touched (or after a submit attempt) so the
  // form does not nag while it is still being filled in.
  const [touched, setTouched] = useState<
    Partial<Record<MaintenanceFormField, boolean>>
  >({});
  const [submitAttempted, setSubmitAttempted] = useState(false);

  // Unsaved-changes guard: a dirty form intercepts close/navigation and routes
  // through a discard-confirmation modal.

  // Mutations
  const createMutation = maintenanceClient.createMaintenance.useMutation({
    toast: { ok: "Maintenance created", fail: "Failed to create maintenance" },
    onSuccess: (created) => {
      // Saved: no "Discard changes?" on the close or on opening the new
      // window (UX re-check N2).
      guard.markSaved();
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

  const updateMutation = maintenanceClient.updateMaintenance.useMutation({
    toast: { ok: "Maintenance updated", fail: "Failed to update maintenance" },
    onSuccess: () => {
      guard.markSaved();
      onSave();
    },
  });

  // Reset form when maintenance changes
  useEffect(() => {
    setTouched({});
    setSubmitAttempted(false);
    if (maintenance) {
      setTitle(maintenance.title);
      setDescription(maintenance.description ?? "");
      setStartAt(new Date(maintenance.startAt));
      setEndAt(new Date(maintenance.endAt));
      setSelectedSystemIds(new Set(maintenance.systemIds));
      setSuppressNotifications(maintenance.suppressNotifications);
    } else {
      // Default to 1 hour from now to 2 hours from now
      const now = new Date();
      const start = new Date(now.getTime() + 60 * 60 * 1000);
      const end = new Date(now.getTime() + 2 * 60 * 60 * 1000);
      setTitle("");
      setDescription("");
      setStartAt(start);
      setEndAt(end);
      setSelectedSystemIds(new Set(presetSystemIds));
      setSuppressNotifications(false);
      setOwnerTeamId(null);
      setOwnerTeamError(null);
    }
  }, [maintenance, open, presetSystemIds]);

  // Per-field error map (single source of truth for inline errors + validity).
  const fieldErrors = deriveMaintenanceFieldErrors({
    title,
    selectedSystemCount: selectedSystemIds.size,
    startAt,
    endAt,
  });
  const isValid = isMaintenanceFormValid(fieldErrors);
  const showError = (field: MaintenanceFormField): string | undefined =>
    touched[field] || submitAttempted ? fieldErrors[field] : undefined;
  const markTouched = (field: MaintenanceFormField) =>
    setTouched((prev) => ({ ...prev, [field]: true }));

  // Dirty tracking: compare the live editor fields against the maintenance's
  // persisted values (or the create-mode defaults). Status updates, hotlinks
  // and team access are self-persisting on the detail page, so they are not
  // part of this dialog's "unsaved" surface.
  const isDirty = (() => {
    const currentSystemIds = [...selectedSystemIds].toSorted();
    if (maintenance) {
      const initialSystemIds = [...maintenance.systemIds].toSorted();
      const systemsChanged =
        initialSystemIds.length !== currentSystemIds.length ||
        initialSystemIds.some((id, i) => id !== currentSystemIds[i]);
      const startChanged =
        startAt?.getTime() !== new Date(maintenance.startAt).getTime();
      const endChanged =
        endAt?.getTime() !== new Date(maintenance.endAt).getTime();
      return (
        title !== maintenance.title ||
        description !== (maintenance.description ?? "") ||
        suppressNotifications !== maintenance.suppressNotifications ||
        startChanged ||
        endChanged ||
        systemsChanged
      );
    }
    // Create mode: the baseline is whatever was PRE-SELECTED (e.g. opened from a
    // system's "Schedule maintenance"), not an empty set - otherwise the form
    // counts as dirty the moment it opens and closing it nags to discard.
    const preset = [...(presetSystemIds ?? [])].toSorted();
    const systemsChanged =
      preset.length !== currentSystemIds.length ||
      preset.some((id, i) => id !== currentSystemIds[i]);
    return (
      title.trim() !== "" ||
      description.trim() !== "" ||
      suppressNotifications ||
      systemsChanged ||
      ownerTeamId !== null
    );
  })();

  const guard = useUnsavedChangesGuard({
    dirty: isDirty && open,
    prompt: {
      title: "Discard changes?",
      description:
        "You have unsaved changes. If you leave now, they will be lost.",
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
    markTouched("systems");
    setSelectedSystemIds(new Set(ids));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    setOwnerTeamError(null);

    if (!isValid) {
      // Inline errors now reveal for every field; nothing further to do.
      return;
    }
    // Re-narrow for the mutation payloads; an empty error map already
    // guarantees both dates are present, so this branch is unreachable.
    if (!startAt || !endAt) return;

    if (maintenance) {
      updateMutation.mutate({
        id: maintenance.id,
        title,
        description: description || undefined,
        suppressNotifications,
        startAt,
        endAt,
        systemIds: [...selectedSystemIds],
      });
    } else {
      createMutation.mutate({
        title,
        description,
        suppressNotifications,
        startAt,
        endAt,
        systemIds: [...selectedSystemIds],
        teamId: ownerTeamId ?? undefined,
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

  const titleError = showError("title");
  const systemsError = showError("systems");
  const startError = showError("startAt");
  const endError = showError("endAt");

  return (
    <>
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
                {maintenance ? "Edit maintenance" : "Schedule maintenance"}
              </DialogTitle>
              <DialogDescription className="sr-only">
                {maintenance
                  ? "Modify the settings for this scheduled maintenance"
                  : "Schedule a new maintenance window for your systems"}
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-6 py-4">
              {/* Basic Info Section */}
              <div className="grid gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="title" required>
                    Title
                  </Label>
                  <Input
                    id="title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    onBlur={() => markTouched("title")}
                    placeholder="Database maintenance"
                    autoFocus
                    aria-invalid={titleError ? true : undefined}
                    aria-describedby={titleError ? "title-error" : undefined}
                  />
                  <FormError id="title-error">{titleError}</FormError>
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="description">Description</Label>
                  <MarkdownEditor
                    id="description"
                    value={description}
                    onChange={setDescription}
                    onMentionSearch={onMentionSearch}
                    placeholder="Details about the maintenance..."
                    rows={3}
                  />
                  <p className="text-xs text-muted-foreground">
                    Markdown supported, and <code>#</code> links another incident
                    or maintenance.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div
                    className="grid gap-2"
                    role="group"
                    aria-labelledby={startLabelId}
                    aria-describedby={startError ? startErrorId : undefined}
                  >
                    <Label id={startLabelId} required>
                      Start
                    </Label>
                    <DateTimePicker
                      value={startAt}
                      onChange={(date) => {
                        markTouched("startAt");
                        // Rescheduling keeps the window's length.
                        const moved = moveWindowStart({
                          startAt,
                          endAt,
                          nextStart: date,
                        });
                        setStartAt(moved.startAt);
                        setEndAt(moved.endAt);
                      }}
                    />
                    <FormError id={startErrorId}>{startError}</FormError>
                  </div>
                  <div
                    className="grid gap-2"
                    role="group"
                    aria-labelledby={endLabelId}
                    aria-describedby={endError ? endErrorId : undefined}
                  >
                    <Label id={endLabelId} required>
                      End
                    </Label>
                    <DateTimePicker
                      value={endAt}
                      onChange={(date) => {
                        markTouched("endAt");
                        setEndAt(date);
                      }}
                      minDate={startAt}
                    />
                    <FormError id={endErrorId}>{endError}</FormError>
                  </div>
                </div>

                <div className="grid gap-2">
                  <Label htmlFor={durationId}>Duration</Label>
                  <DurationInput
                    id={durationId}
                    storedAs="ms"
                    value={windowDurationMs({ startAt, endAt })}
                    onChange={(durationMs) => {
                      markTouched("endAt");
                      const nextEnd = endAtForDuration({ startAt, durationMs });
                      if (nextEnd) setEndAt(nextEnd);
                    }}
                    presets={["30m", "1h", "2h", "4h", "1d"]}
                    min="1m"
                    max="365d"
                    unitAriaLabel="Duration unit"
                  />
                  <p className="text-xs text-muted-foreground">
                    Sets the end from the start. Moving the start keeps the
                    duration.
                  </p>
                </div>

                <div className="grid gap-2">
                  <Label htmlFor={systemsId} required>
                    Affected systems
                  </Label>
                  <ScopedResourcePicker
                    id={systemsId}
                    resourceType={catalogResourceTypes.system}
                    action={systemPickAction}
                    noun="system"
                    multiple
                    value={[...selectedSystemIds]}
                    onChange={handleSystemChange}
                    invalid={Boolean(systemsError)}
                    aria-describedby={systemsError ? systemsErrorId : undefined}
                  />
                  <FormError id={systemsErrorId}>{systemsError}</FormError>
                </div>

                {/* Notification Suppression Toggle */}
                <div className="border rounded-md p-4 bg-surface-inset">
                  <div
                    className="flex items-center gap-3 cursor-pointer"
                    onClick={() =>
                      setSuppressNotifications(!suppressNotifications)
                    }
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
                        downstream dependency impact notifications will not be
                        sent for affected systems while this maintenance is
                        active.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Owning-team picker - only shown when creating a new maintenance */}
              {!maintenance?.id && (
                <div className="border-t pt-4">
                  {/* A maintenance follows its systems: the teams that manage
                      them manage it, so an owning team is optional. */}
                  <TeamOwnershipPicker
                    value={ownerTeamId}
                    onChange={(teamId) => {
                      setOwnerTeamId(teamId);
                      setOwnerTeamError(null);
                    }}
                    allowGlobal
                    label="Owning team (optional)"
                    error={ownerTeamError}
                    parentResourceType="catalog.system"
                    parentResourceIds={[...selectedSystemIds]}
                  />
                </div>
              )}

              {/* Editing this maintenance's status updates, hotlinks and team
                  access is done on its detail page — the living data lives
                  there, not in this deferred-save form. */}
              {maintenance && (
                <p className="border-t pt-4 text-xs text-muted-foreground">
                  Status updates, hotlinks and team access are managed on the{" "}
                  <Link
                    to={resolveRoute(maintenanceRoutes.routes.detail, {
                      maintenanceId: maintenance.id,
                    })}
                    onClick={() => onOpenChange(false)}
                    className="text-primary underline underline-offset-2 hover:no-underline"
                  >
                    maintenance's detail page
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
                {saving ? "Saving..." : maintenance ? "Save changes" : "Schedule maintenance"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

    </>
  );
};
