import React, { useMemo, useState } from "react";
import {
  toJsonSchema,
  type FormDefinition,
  type SettingsStoreDefinition,
} from "@checkstack/common";
import { isSecretFieldPath } from "@checkstack/common/host";
import type { z } from "zod";
import { SchemaForm } from "./DynamicForm/SchemaForm";
import { isDirty } from "./DynamicForm/schemaForm.logic";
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
  pending?: boolean;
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
  /**
   * The secret fields that really hold a stored value. Only these show the
   * "stored, leave empty to keep" state; a never-saved secret shows an empty
   * input. The redacted read cannot tell the two apart, so a caller that
   * knows (a stored-secret list from its API) passes it; without it no secret
   * claims to be stored (a blank secret still keeps the stored one on save).
   */
  storedSecretFields?: readonly string[];
}

/**
 * The secret fields to show as stored: the schema's secrets that the caller
 * reports as stored. Never the whole schema: a never-saved form must not claim
 * a secret is stored.
 */
export function storedSettingsSecrets({
  schema,
  stored,
}: {
  schema: z.ZodObject;
  stored: readonly string[] | undefined;
}): string[] {
  if (!stored) return [];
  return stored.filter((path) => isSecretFieldPath({ schema, path }));
}

/**
 * The draft after the stored value changed underneath it (another section of
 * the page saved the same settings set): edited fields keep the edit, the
 * others take the new value. Without it an untouched form would count as
 * edited. Pure.
 */
export function followLoaded({
  draft,
  before,
  next,
}: {
  draft: Record<string, unknown>;
  before: Record<string, unknown>;
  next: Record<string, unknown>;
}): Record<string, unknown> {
  const edited = Object.entries(draft).filter(([key, value]) =>
    isDirty({ value: { value }, initialValue: { value: before[key] } }),
  );
  return { ...next, ...Object.fromEntries(edited) };
}

/** The form definition of a settings schema (sections come from `defineForm`). */
function settingsForm<S extends z.ZodObject>(schema: S): FormDefinition<S> {
  return { schema, sections: [], toJsonSchema: () => toJsonSchema(schema) };
}

/**
 * A settings section rendered from a `defineSettings` schema with
 * `SchemaForm`: the loaded value seeds the form (a later refetch updates the
 * fields nobody edited and never overwrites an edit), and saving follows the platform's one error model
 * (an error summary on submit, inline errors after it, "Unsaved changes" with
 * Discard). Save stays off and reads "No changes" until something changed. Use it for every section that edits one settings set; a guard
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
  pending = false,
  id,
  idPrefix,
  saveBar = "static",
  autoSave = false,
  storedSecretFields,
}: SettingsFormProps<S>): React.ReactElement {
  const form = useMemo(() => settingsForm(settings.schema), [settings.schema]);
  const secrets = useMemo(
    () => storedSettingsSecrets({ schema: settings.schema, stored: storedSecretFields }),
    [settings.schema, storedSecretFields],
  );
  const loaded = useMemo(
    () => (value ? { ...settings.default, ...value } : undefined),
    [settings.default, value],
  );
  const [draft, setDraft] = useState<Record<string, unknown> | undefined>();
  const [seen, setSeen] = useState<Record<string, unknown> | undefined>();
  useInitOnceForKey({
    value: loaded,
    // By content: the caller may pass a new object on every render.
    key: useMemo(() => JSON.stringify(loaded), [loaded]),
    onInit: (next) => {
      setDraft(draft && seen ? followLoaded({ draft, before: seen, next }) : next);
      setSeen(next);
    },
  });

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
        onValueChange={(next) => {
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
        pending={pending}
        requireChanges
        keepExistingSecretFields={secrets.length > 0 ? secrets : undefined}
        saveBar={autoSave ? "none" : saveBar}
        idPrefix={idPrefix}
      />
    </div>
  );
}
