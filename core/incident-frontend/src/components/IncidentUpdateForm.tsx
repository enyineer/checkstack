import { userFacingErrorText, requiredMessage, CHANGES_SAVED } from "@checkstack/common";
import React, { useState } from "react";
import { usePluginClient, useMentions } from "@checkstack/frontend-api";
import { IncidentApi } from "../api";
import type {
  IncidentStatus,
  IncidentUpdate,
  IncidentVisibility,
} from "@checkstack/incident-common";
import { IncidentVisibilityEnum } from "@checkstack/incident-common";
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
import { presentIncidentStatus } from "../utils/badges";
import { INCIDENT_VISIBILITY_OPTIONS } from "../utils/visibilityOptions";

interface IncidentUpdateFormProps {
  incidentId: string;
  /** The incident's current status, shown inline on the "Keep current" option. */
  currentStatus: IncidentStatus;
  onSuccess: () => void;
  onCancel?: () => void;
  /**
   * When set, the form edits this existing update in place (Item 2) instead of
   * posting a new one: fields are pre-filled and submit calls `editUpdate`.
   */
  editing?: IncidentUpdate;
}

/**
 * Reusable form for adding (or editing) status updates on an incident.
 * Used on the IncidentDetailPage.
 */
export const IncidentUpdateForm: React.FC<IncidentUpdateFormProps> = ({
  incidentId,
  currentStatus,
  onSuccess,
  onCancel,
  editing,
}) => {
  const incidentClient = usePluginClient(IncidentApi);
  // Inline errors (never toast-only): revealed by the first submit.
  const [submitAttempted, setSubmitAttempted] = useState(false);
  // `#` opens a picker over every mentionable record type - incidents,
  // maintenances, anything a plugin registers. The reference is stored as WHAT
  // it points at, so it resolves correctly in the app, on a status page, and in
  // an email, instead of freezing one URL that is wrong in two of the three.
  const { onMentionSearch } = useMentions();

  const [message, setMessage] = useState(editing?.message ?? "");
  const [statusChange, setStatusChange] = useState<IncidentStatus | "">(
    editing?.statusChange ?? "",
  );
  // Audience for this update. Defaults to `public`; `logged_in` restricts it to
  // signed-in users and `internal` makes it an operator-only note that only
  // incident managers can see and that never broadcasts to followers.
  const [visibility, setVisibility] = useState<IncidentVisibility>(
    editing?.visibility ?? "public",
  );
  // Published time of the update. Editable only when editing an existing update;
  // re-timing re-orders the timeline (and can re-derive the incident status).
  const [publishedAt, setPublishedAt] = useState<Date | null>(
    editing ? new Date(editing.createdAt) : null,
  );

  const isEditing = Boolean(editing);

  const addUpdateMutation = incidentClient.addUpdate.useMutation({
    toast: { ok: "Update posted." },
    onSuccess: () => {
      setMessage("");
      setStatusChange("");
      setVisibility("public");
      setSubmitAttempted(false);
      onSuccess();
    },
  });

  const editUpdateMutation = incidentClient.editUpdate.useMutation({
    toast: { ok: CHANGES_SAVED },
    onSuccess: () => {
      onSuccess();
    },
  });

  const messageError =
    submitAttempted && !message.trim() ? requiredMessage({ field: "message" }) : undefined;
  const failed = addUpdateMutation.error ?? editUpdateMutation.error;
  const saveError = failed ? userFacingErrorText({ error: failed }) : undefined;

  const handleSubmit = () => {
    setSubmitAttempted(true);
    if (!message.trim()) return;

    if (editing) {
      editUpdateMutation.mutate({
        id: editing.id,
        incidentId,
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
      incidentId,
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
              v === "__keep_current__" ? "" : (v as IncidentStatus),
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
                : `Keep current (${presentIncidentStatus(currentStatus).label})`}
            </SelectItem>
            <SelectItem value="investigating">Investigating</SelectItem>
            <SelectItem value="identified">Identified</SelectItem>
            <SelectItem value="fixing">Fixing</SelectItem>
            <SelectItem value="monitoring">Monitoring</SelectItem>
            <SelectItem value="resolved">Resolved</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-2">
        <Label>Visibility</Label>
        <Select
          value={visibility}
          onValueChange={(v) => setVisibility(IncidentVisibilityEnum.parse(v))}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {INCIDENT_VISIBILITY_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          {visibility === "internal"
            ? "Only people who can manage this incident see it. Nobody is notified."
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
