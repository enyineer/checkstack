import React, { useState } from "react";
import { usePluginClient, useMentions } from "@checkstack/frontend-api";
import { MaintenanceApi } from "../api";
import type {
  MaintenanceStatus,
  MaintenanceUpdate,
  MaintenanceVisibility,
} from "@checkstack/maintenance-common";
import { MaintenanceVisibilityEnum } from "@checkstack/maintenance-common";
import {
  Button,
  CancelButton,
  MarkdownEditor,
  Label,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  DateTimePicker,
  FormError,
  Spinner,
  SaveChangesButton,
  Panel,
} from "@checkstack/ui";
import { userFacingErrorText, requiredMessage, CHANGES_SAVED } from "@checkstack/common";
import { presentMaintenanceStatus } from "../utils/badges";
import { MAINTENANCE_VISIBILITY_OPTIONS } from "../utils/visibilityOptions";

interface MaintenanceUpdateFormProps {
  maintenanceId: string;
  /** The maintenance's current status, shown inline on "Keep current". */
  currentStatus: MaintenanceStatus;
  onSuccess: () => void;
  onCancel?: () => void;
  /**
   * When set, the form edits this existing update in place (Item 2) instead of
   * posting a new one: fields are pre-filled and submit calls `editUpdate`.
   */
  editing?: MaintenanceUpdate;
}

/**
 * Reusable form for adding (or editing) status updates on a maintenance.
 * Used by the updates section on MaintenanceDetailPage.
 */
export const MaintenanceUpdateForm: React.FC<MaintenanceUpdateFormProps> = ({
  maintenanceId,
  currentStatus,
  onSuccess,
  onCancel,
  editing,
}) => {
  const maintenanceClient = usePluginClient(MaintenanceApi);
  // Inline errors (never toast-only): revealed by the first submit.
  const [submitAttempted, setSubmitAttempted] = useState(false);
  // `#` opens a picker over every mentionable record type - incidents,
  // maintenances, anything a plugin registers. The reference is stored as WHAT
  // it points at, so it resolves correctly in the app, on a status page, and in
  // an email, instead of freezing one URL that is wrong in two of the three.
  const { onMentionSearch } = useMentions();

  const [message, setMessage] = useState(editing?.message ?? "");
  const [statusChange, setStatusChange] = useState<MaintenanceStatus | "">(
    editing?.statusChange ?? "",
  );
  // Audience for this update. Defaults to `public`; `logged_in` restricts it to
  // signed-in users and `internal` makes it an operator-only note that only
  // maintenance managers can see and that never broadcasts to followers.
  const [visibility, setVisibility] = useState<MaintenanceVisibility>(
    editing?.visibility ?? "public",
  );
  // Published time of the update. Editable only when editing an existing update;
  // re-timing re-orders the timeline (and can re-derive the maintenance status).
  const [publishedAt, setPublishedAt] = useState<Date | null>(
    editing ? new Date(editing.createdAt) : null,
  );

  const isEditing = Boolean(editing);

  const addUpdateMutation = maintenanceClient.addUpdate.useMutation({
    toast: { ok: "Update posted." },
    onSuccess: () => {
      setMessage("");
      setStatusChange("");
      setVisibility("public");
      setSubmitAttempted(false);
      onSuccess();
    },
  });

  const editUpdateMutation = maintenanceClient.editUpdate.useMutation({
    toast: { ok: CHANGES_SAVED },
    onSuccess: () => {
      onSuccess();
    },
  });

  const messageError =
    submitAttempted && !message.trim() ? requiredMessage({ field: "message" }) : undefined;
  const failed = addUpdateMutation.error ?? editUpdateMutation.error;
  const saveError = failed
    ? userFacingErrorText({ error: failed })
    : undefined;

  const handleSubmit = () => {
    setSubmitAttempted(true);
    if (!message.trim()) return;

    if (editing) {
      editUpdateMutation.mutate({
        id: editing.id,
        maintenanceId,
        message,
        // `null` removes it; leaving it out would keep the stored one.
        statusChange: statusChange || null,
        visibility,
        // Only send a new time when the picker holds a valid value; omitting it
        // leaves the published time unchanged.
        createdAt: publishedAt ?? undefined,
      });
      return;
    }

    addUpdateMutation.mutate({
      maintenanceId,
      message,
      statusChange: statusChange || undefined,
      visibility,
    });
  };

  const pending = addUpdateMutation.isPending || editUpdateMutation.isPending;

  return (
    <Panel surface="inset" padding="lg" className="space-y-3">
      <div className="grid gap-2">
        <Label htmlFor="updateMessage" required>
          Update message
        </Label>
        <MarkdownEditor
          id="updateMessage"
          value={message}
          onValueChange={setMessage}
          onMentionSearch={onMentionSearch}
          placeholder="Describe the status update..."
          rows={3}
          invalid={messageError !== undefined}
          ariaDescribedBy="updateMessage-error"
        />
        <FormError id="updateMessage-error">{messageError}</FormError>
        <p className="text-xs text-muted-foreground">
          Markdown works, and <code>#</code> links another incident or
          maintenance.
        </p>
      </div>
      <div className="grid gap-2">
        <Label optional>Change status</Label>
        <Select
          value={statusChange || "__keep_current__"}
          onValueChange={(v) =>
            setStatusChange(
              v === "__keep_current__" ? "" : (v as MaintenanceStatus),
            )
          }
        >
          <SelectTrigger>
            <SelectValue placeholder="Keep current status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__keep_current__">
              {editing
                ? "No status change"
                : `Keep current (${presentMaintenanceStatus(currentStatus).label})`}
            </SelectItem>
            <SelectItem value="scheduled">Scheduled</SelectItem>
            <SelectItem value="in_progress">In progress</SelectItem>
            <SelectItem value="completed">Completed</SelectItem>
            <SelectItem value="cancelled">Canceled</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-2">
        <Label>Visibility</Label>
        <Select
          value={visibility}
          onValueChange={(v) => setVisibility(MaintenanceVisibilityEnum.parse(v))}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {MAINTENANCE_VISIBILITY_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          {visibility === "internal"
            ? "Only people who can manage this maintenance see it. Nobody is notified."
            : visibility === "logged_in"
              ? "Visible only to signed-in users, not the public."
              : "Visible to everyone, including the public status page."}
        </p>
      </div>
      {isEditing && (
        <div className="grid gap-2">
          <Label>Published date &amp; time</Label>
          <DateTimePicker value={publishedAt} onValueChange={setPublishedAt} />
          <p className="text-xs text-muted-foreground">
            Adjust when this update was published. Changing it re-orders the
            timeline.
          </p>
        </div>
      )}
      <FormError>{saveError}</FormError>
      <div className="flex gap-2 justify-end">
        {onCancel && (
          <CancelButton size="sm" onClick={onCancel} />
        )}
        {editing ? (
          <SaveChangesButton
            size="sm"
            dirty={
              message !== editing.message ||
              statusChange !== (editing.statusChange ?? "") ||
              visibility !== editing.visibility ||
              publishedAt?.getTime() !== new Date(editing.createdAt).getTime()
            }
            pending={pending}
            onSave={handleSubmit}
          />
        ) : (
          <Button size="sm" onClick={handleSubmit} disabled={pending}>
            {pending ? (
              <>
                <Spinner size="sm" className="mr-1" />
                Posting...
              </>
            ) : (
              "Post update"
            )}
          </Button>
        )}
      </div>
    </Panel>
  );
};
