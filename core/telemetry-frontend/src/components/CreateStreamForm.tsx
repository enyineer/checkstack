import { useState } from "react";
import type { z } from "zod";
import type { FormDefinition } from "@checkstack/common";
import { TeamOwnershipPicker } from "@checkstack/auth-frontend";
import { settingsValueToStreamUpdate } from "@checkstack/telemetry-common";
import { SchemaForm } from "@checkstack/ui";

/** What a new stream is created with. */
export interface CreateStreamInput {
  name: string;
  description?: string;
  environmentId?: string;
  teamId?: string;
}

export interface CreateStreamFormProps {
  /** The stream kind's create form (name, description, environment). */
  form: FormDefinition<z.ZodObject>;
  /** DOM id prefix, unique per stream kind. */
  idPrefix: string;
  /** The caller may create a global stream (holds the global manage rule). */
  allowGlobal: boolean;
  /** The owning-team error of the last create, shown at the team picker. */
  teamError: string | null;
  onTeamChange: () => void;
  /** Create the stream; throw to keep the form (the mutation toasts the reason). */
  onCreate: (input: CreateStreamInput) => Promise<unknown>;
}

/**
 * The create form shared by the log, metric and trace stream dialogs: the
 * owning team plus the kind's details form (inline errors, a caller-scoped
 * environment picker).
 */
export function CreateStreamForm({
  form,
  idPrefix,
  allowGlobal,
  teamError,
  onTeamChange,
  onCreate,
}: CreateStreamFormProps) {
  const [value, setValue] = useState<Record<string, unknown>>({});
  const [ownerTeamId, setOwnerTeamId] = useState<string | null>(null);

  return (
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
        onChange={setValue}
        idPrefix={idPrefix}
        saveBar="static"
        submitLabel="Create stream"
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
    </div>
  );
}
