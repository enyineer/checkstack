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

export interface StreamSettingsSchemaFormProps<C extends object, CIn> {
  /** The stream kind's settings form (declared once in its `*-common`). */
  form: FormDefinition<z.ZodObject>;
  /** The kind's config update schema; the edited config is parsed with it. */
  configInputSchema: z.ZodType<CIn>;
  stream: StreamSettingsSource<C> & { id: string };
  /** The config keys the form edits; only those are sent on save. */
  configKeys: readonly (keyof C & string)[];
  /** False for read-only viewers: every control is disabled. */
  canManage: boolean;
  /** Save the update; throw to keep the form as is (the mutation toasts the reason). */
  onSave: (update: Omit<StreamSettingsUpdate, "config"> & { config: CIn }) => Promise<unknown>;
}

/**
 * The settings form of a log, metric or trace stream, rendered by the shared
 * `SchemaForm` from the stream kind's form definition: sections, labelled
 * fields, durations in the stored unit, inline errors and the save bar. The
 * form is seeded once per stream id, so a background refetch never overwrites
 * edits in progress.
 */
export function StreamSettingsSchemaForm<C extends object, CIn>({
  form,
  configInputSchema,
  stream,
  configKeys,
  canManage,
  onSave,
}: StreamSettingsSchemaFormProps<C, CIn>) {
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
        onValueChange={setForm}
        initialValue={initialValue}
        onDiscard={() => setForm(initialValue)}
        idPrefix={`stream-${stream.id}`}
        submitLabel="Save changes"
        onSubmit={async (parsed: Record<string, unknown>) => {
          const update = settingsValueToStreamUpdate({ value: parsed, configKeys });
          await onSave({ ...update, config: configInputSchema.parse(update.config) });
        }}
      />
    </fieldset>
  );
}
