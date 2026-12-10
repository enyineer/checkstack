import React, { useMemo, useState } from "react";
import { toJsonSchema, type SettingsStoreDefinition } from "@checkstack/common";
import { Button } from "./Button";
import { DynamicForm } from "./DynamicForm";
import { LoadingSpinner } from "./LoadingSpinner";
import { useInitOnceForKey } from "../hooks/useInitOnceForKey";

export interface SettingsFormProps {
  /**
   * The `defineSettings` definition the form edits. The fields, labels, bounds
   * and secret markers all come from its zod schema, so the form cannot drift
   * from the stored shape the backend validates.
   */
  settings: Pick<SettingsStoreDefinition, "schema" | "default">;
  /** The loaded value (what the get procedure returned); `undefined` while loading. */
  value: Record<string, unknown> | undefined;
  /** Called with the edited value when the user saves. */
  onSave: (value: Record<string, unknown>) => void;
  /** The save mutation is in flight. */
  saving?: boolean;
  /** Label of the save button, e.g. "Save retention". */
  saveLabel: string;
  /** DOM id of the form wrapper (a `#field-<id>` deep-link target). */
  id?: string;
  /** Save button variant. */
  variant?: "primary" | "outline";
}

/**
 * A plain settings form rendered from a `defineSettings` schema: the loaded
 * value seeds the form once (a background refetch never overwrites edits),
 * `DynamicForm` renders the fields and validates them, and the save button is
 * disabled until the value is valid. Use it for a settings section that is one
 * form over one settings set; keep a custom UI for anything richer.
 *
 * Secret fields render as password inputs and are never part of the loaded
 * value; leaving one blank keeps the stored secret.
 */
export function SettingsForm({
  settings,
  value,
  onSave,
  saving = false,
  saveLabel,
  id,
  variant = "primary",
}: SettingsFormProps): React.ReactElement {
  const schema = useMemo(
    () => toJsonSchema(settings.schema),
    [settings.schema],
  );
  const [draft, setDraft] = useState<Record<string, unknown>>({
    ...settings.default,
  });
  const [valid, setValid] = useState(true);
  useInitOnceForKey(value, value ? "loaded" : undefined, (loaded) =>
    setDraft({ ...settings.default, ...loaded }),
  );

  if (!value) {
    return (
      <div className="flex justify-center py-4">
        <LoadingSpinner />
      </div>
    );
  }

  return (
    <div className="space-y-4" id={id}>
      <DynamicForm
        schema={schema}
        value={draft}
        onChange={setDraft}
        onValidChange={setValid}
      />
      <Button
        variant={variant}
        onClick={() => onSave(draft)}
        disabled={saving || !valid}
      >
        {saving ? "Saving..." : saveLabel}
      </Button>
    </div>
  );
}
