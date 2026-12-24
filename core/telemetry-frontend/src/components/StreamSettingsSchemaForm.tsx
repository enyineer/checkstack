import { useRef } from "react";
import type { z } from "zod";
import type { FormDefinition } from "@checkstack/common";
import {
  settingsValueToStreamUpdate,
  streamToSettingsValue,
  type StreamSettingsSource,
  type StreamSettingsUpdate,
} from "@checkstack/telemetry-common";
import { isDeepEqual, SchemaForm, useEditorForm } from "@checkstack/ui";
import { useStreamSettingsPart } from "./StreamSettingsPage";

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
 * `SchemaForm` from the stream kind's form definition: sections, labeled
 * fields, durations in the stored unit and inline errors. It saves with the bar
 * of the {@link StreamSettingsPage} around it.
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
  // Seeded once per stream id: a background refetch never clobbers edits.
  const editor = useEditorForm({
    data: stream,
    key: (s) => s.id,
    toForm: toValue,
    initial: toValue(stream),
    // Compare what would be sent: an emptied field is the same as an unset one.
    isEqual: (a, b) =>
      isDeepEqual(
        settingsValueToStreamUpdate({ value: a, configKeys }),
        settingsValueToStreamUpdate({ value: b, configKeys }),
      ),
  });

  const formId = `stream-settings-${stream.id}`;
  // The page's save bar submits the form, so its problems show in place. The
  // submit handler runs before `requestSubmit` returns: no run means a problem.
  const requested = useRef(false);
  const run = useRef<Promise<boolean> | undefined>(undefined);
  const { pending, saveAll } = useStreamSettingsPart({
    id: "details",
    dirty: editor.dirty,
    canSave: canManage,
    reset: editor.reset,
    save: async () => {
      const element = document.querySelector<HTMLFormElement>(`#${CSS.escape(formId)}`);
      run.current = undefined;
      requested.current = true;
      element?.requestSubmit();
      requested.current = false;
      return (await run.current) ?? false;
    },
  });

  return (
    <fieldset disabled={!canManage} className="min-w-0">
      <SchemaForm
        key={stream.id}
        form={form}
        formId={formId}
        value={editor.form}
        onValueChange={editor.setForm}
        idPrefix={`stream-${stream.id}`}
        saveBar="none"
        pending={pending}
        onSubmit={async (parsed: Record<string, unknown>) => {
          if (!requested.current) {
            // Enter in a field saves the page, like the button.
            queueMicrotask(() => void saveAll());
            return;
          }
          run.current = editor.submit(async () => {
            const update = settingsValueToStreamUpdate({ value: parsed, configKeys });
            await onSave({ ...update, config: configInputSchema.parse(update.config) });
          });
          await run.current;
        }}
      />
    </fieldset>
  );
}
