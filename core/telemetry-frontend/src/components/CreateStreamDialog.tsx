import React, { useState } from "react";
import type { z } from "zod";
import type { FormDefinition } from "@checkstack/common";
import { TeamOwnershipPicker } from "@checkstack/auth-frontend";
import {
  settingsValueToStreamUpdate,
  STREAM_KIND_WORDS,
  type TelemetrySignal,
} from "@checkstack/telemetry-common";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormError,
  SchemaForm,
  DialogCancel,
} from "@checkstack/ui";

/** What a new stream is created with. */
export interface CreateStreamInput {
  name: string;
  description?: string;
  environmentId?: string;
  teamId?: string;
}

export interface CreateStreamDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the stream keeps: names the dialog and says what comes next. */
  signal: TelemetrySignal;
  /** The stream kind's create form (name, description, environment). */
  form: FormDefinition<z.ZodObject>;
  /** DOM id prefix, unique per stream kind. */
  idPrefix: string;
  /** The caller may create a global stream (holds the global manage rule). */
  allowGlobal: boolean;
  /** The create call is in flight. */
  creating: boolean;
  /** The owning-team error of the last create, shown at the team picker. */
  teamError: string | null;
  /** Any other server error of the last create, shown above the buttons. */
  formError: string | null;
  /** The owner team changed: clear the errors of the last create. */
  onTeamChange: () => void;
  /** Create the stream; throw to keep the form open with its values. */
  onCreate: (input: CreateStreamInput) => Promise<unknown>;
}

/**
 * The create dialog shared by the log, metric and trace stream plugins, so the
 * three read and behave the same: the owning team, the kind's details form
 * (validated with the server's schema, inline errors), server errors inline,
 * and Cancel / "Create stream" in the dialog footer. Enter in a field submits.
 */
export function CreateStreamDialog({
  open,
  onOpenChange,
  signal,
  form,
  idPrefix,
  allowGlobal,
  creating,
  teamError,
  formError,
  onTeamChange,
  onCreate,
}: CreateStreamDialogProps): React.ReactElement {
  const words = STREAM_KIND_WORDS[signal];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Top-anchored: inline errors and the environment picker change the
          height while the dialog is open. */}
      <DialogContent size="md" anchor="top">
        <DialogHeader>
          <DialogTitle>New {words.singular}</DialogTitle>
          <DialogDescription>
            A stream keeps the {words.data} of one or more systems. After you
            create it, create a source that sends {words.data} to it.
          </DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so every open starts empty. */}
        {open && (
          <CreateStreamFields
            form={form}
            idPrefix={idPrefix}
            allowGlobal={allowGlobal}
            creating={creating}
            teamError={teamError}
            formError={formError}
            onTeamChange={onTeamChange}
            onCreate={onCreate}
            onCancel={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function CreateStreamFields({
  form,
  idPrefix,
  allowGlobal,
  creating,
  teamError,
  formError,
  onTeamChange,
  onCreate,
  onCancel,
}: Omit<CreateStreamDialogProps, "open" | "onOpenChange" | "signal"> & {
  onCancel: () => void;
}): React.ReactElement {
  const [value, setValue] = useState<Record<string, unknown>>({});
  const [ownerTeamId, setOwnerTeamId] = useState<string | null>(null);
  // The footer button sits outside the schema form and submits it through
  // `form={formId}`: the form's own validation (summary + inline errors) runs,
  // and Enter in a single-line field submits it like any dialog form.
  const formId = `${idPrefix}-form`;

  return (
    <>
      <div className="space-y-4">
        <TeamOwnershipPicker
          value={ownerTeamId}
          onChange={(id) => {
            setOwnerTeamId(id);
            onTeamChange();
          }}
          allowGlobal={allowGlobal}
          error={teamError}
        />
        <SchemaForm
          form={form}
          value={value}
          onValueChange={setValue}
          idPrefix={idPrefix}
          saveBar="none"
          formId={formId}
          pending={creating}
          onSubmit={async (parsed: Record<string, unknown>) => {
            const details = settingsValueToStreamUpdate({ value: parsed, configKeys: [] });
            await onCreate({
              name: details.name,
              description: details.description ?? undefined,
              environmentId: details.environmentId ?? undefined,
              teamId: ownerTeamId ?? undefined,
            });
          }}
        />
        <FormError>{formError}</FormError>
      </div>
      <DialogFooter>
        <DialogCancel onClick={onCancel} disabled={creating}>Cancel</DialogCancel>
        <Button type="submit" form={formId} disabled={creating}>
          {creating ? "Creating..." : "Create stream"}
        </Button>
      </DialogFooter>
    </>
  );
}
