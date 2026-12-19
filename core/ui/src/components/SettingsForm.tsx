import React, { useMemo, useState } from "react";
import {
  secretFieldNames,
  toJsonSchema,
  type FormDefinition,
  type SettingsStoreDefinition,
} from "@checkstack/common";
import type { z } from "zod";
import { SchemaForm } from "./DynamicForm/SchemaForm";
import { LoadingSpinner } from "./LoadingSpinner";
import { useInitOnceForKey } from "../hooks/useInitOnceForKey";

export interface SettingsFormProps<S extends z.ZodObject = z.ZodObject> {
  /**
   * The `defineSettings` definition the form edits. The fields, labels,
   * sections, durations, enum labels, bounds and secret markers all come from
   * its zod schema (declare them with `field.*` and `defineForm` in the owning
   * `*-common`), so the form cannot drift from the stored shape the backend
   * and the AI tools validate.
   */
  settings: Pick<SettingsStoreDefinition<S>, "schema" | "default">;
  /** The loaded value (what the get procedure returned); `undefined` while loading. */
  value: Partial<z.input<S>> | undefined;
  /**
   * Called with the value parsed by the settings schema when the person saves
   * a valid form, typed from it. Return the mutation's promise (`mutateAsync`)
   * to keep Save busy until it settles.
   */
  onSave: (value: z.output<S>) => void | Promise<unknown>;
  /** The save mutation is in flight. */
  saving?: boolean;
  /** Label of the save button, e.g. "Save retention". Unused with `autoSave`. */
  saveLabel: string;
  /**
   * Save every valid change at once, with no save bar. For a set of a few
   * switches, where a separate Save step is only friction (final UX critique
   * L13). An invalid change is kept in the form and not saved.
   */
  autoSave?: boolean;
  /** DOM id of the form wrapper (a `#field-<id>` deep-link target). */
  id?: string;
  /** Prefix of the field DOM ids. Set it when a page shows two forms. */
  idPrefix?: string;
  /** `static` (default) for a section or dialog; `sticky` for a long page. */
  saveBar?: "sticky" | "static";
}

/** The form definition of a settings schema (sections come from `defineForm`). */
function settingsForm<S extends z.ZodObject>(schema: S): FormDefinition<S> {
  return { schema, sections: [], toJsonSchema: () => toJsonSchema(schema) };
}

/**
 * A settings section rendered from a `defineSettings` schema with
 * `SchemaForm`: the loaded value seeds the form once (a background refetch
 * never overwrites edits), and saving follows the platform's one error model
 * (an error summary on submit, inline errors after it, "Unsaved changes" with
 * Discard). Use it for every section that edits one settings set; a guard
 * (`scripts/settings-forms.test.ts`) fails when a `defineSettings` has no page
 * rendering it this way.
 *
 * Secret fields render as write-only inputs and are never part of the loaded
 * value; leaving one blank keeps the stored secret.
 */
export function SettingsForm<S extends z.ZodObject>({
  settings,
  value,
  onSave,
  saving = false,
  saveLabel,
  id,
  idPrefix,
  saveBar = "static",
  autoSave = false,
}: SettingsFormProps<S>): React.ReactElement {
  const form = useMemo(() => settingsForm(settings.schema), [settings.schema]);
  const secrets = useMemo(
    () => secretFieldNames(settings.schema),
    [settings.schema],
  );
  const loaded = useMemo(
    () => (value ? { ...settings.default, ...value } : undefined),
    [settings.default, value],
  );
  const [draft, setDraft] = useState<Record<string, unknown> | undefined>();
  useInitOnceForKey(loaded, loaded ? "loaded" : undefined, (next) =>
    setDraft(next),
  );

  if (!loaded || !draft) {
    return (
      <div className="flex justify-center py-4">
        <LoadingSpinner />
      </div>
    );
  }

  return (
    <div id={id}>
      <SchemaForm
        form={form}
        value={draft}
        onChange={(next) => {
          setDraft(next);
          if (!autoSave) return;
          // Fresh form input of the current version: validate with the
          // schema itself (the form only edits the current shape).
          const { schema } = settings;
          const parsed = schema.safeParse(next);
          if (parsed.success) void onSave(parsed.data);
        }}
        initialValue={autoSave ? draft : loaded}
        onDiscard={() => setDraft(loaded)}
        onSubmit={async (parsed) => {
          await onSave(parsed);
        }}
        saving={saving}
        submitLabel={saveLabel}
        keepExistingSecretFields={secrets.length > 0 ? secrets : undefined}
        saveBar={autoSave ? "none" : saveBar}
        idPrefix={idPrefix}
      />
    </div>
  );
}
