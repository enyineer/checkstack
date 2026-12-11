import { useMemo } from "react";
import type { z } from "zod";
import type { FormDefinition } from "@checkstack/common";
import {
  settingsValueToStreamUpdate,
  streamToSettingsValue,
  type StreamSettingsSource,
  type StreamSettingsUpdate,
} from "@checkstack/telemetry-common";
import { SchemaForm, useEditorForm } from "@checkstack/ui";

export interface StreamSettingsSchemaFormProps<C extends object> {
  /** The stream kind's settings form (declared once in its `*-common`). */
  form: FormDefinition<z.ZodObject>;
  stream: StreamSettingsSource<C> & { id: string };
  /** The config keys the form edits; only those are sent on save. */
  configKeys: readonly (keyof C & string)[];
  /** False for read-only viewers: every control is disabled. */
  canManage: boolean;
  /** Save the update; throw to keep the form as is (the mutation toasts the reason). */
  onSave: (update: StreamSettingsUpdate) => Promise<unknown>;
}

/**
 * The settings form of a log, metric or trace stream, rendered by the shared
 * `SchemaForm` from the stream kind's form definition: sections, labelled
 * fields, durations in the stored unit, inline errors and the save bar. The
 * form is seeded once per stream id, so a background refetch never overwrites
 * edits in progress.
 */
export function StreamSettingsSchemaForm<C extends object>({
  form,
  stream,
  configKeys,
  canManage,
  onSave,
}: StreamSettingsSchemaFormProps<C>) {
  const toValue = (source: StreamSettingsSource<C>) =>
    streamToSettingsValue({ stream: source, configKeys });
  const { form: value, setForm } = useEditorForm({
    data: stream,
    key: (s) => s.id,
    toForm: toValue,
    initial: toValue(stream),
  });
  // The stored value "Unsaved changes" compares against; follows a save.
  const initialValue = useMemo(
    () => streamToSettingsValue({ stream, configKeys }),
    [stream, configKeys],
  );

  return (
    <fieldset disabled={!canManage} className="min-w-0">
      <SchemaForm
        key={stream.id}
        form={form}
        value={value}
        onChange={setForm}
        initialValue={initialValue}
        onDiscard={() => setForm(initialValue)}
        idPrefix={`stream-${stream.id}`}
        submitLabel="Save changes"
        onSubmit={async (parsed) => {
          await onSave(
            settingsValueToStreamUpdate({
              value: parsed as Record<string, unknown>,
              configKeys,
            }),
          );
        }}
      />
    </fieldset>
  );
}
