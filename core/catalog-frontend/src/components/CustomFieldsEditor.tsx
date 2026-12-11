import React from "react";
import { KeyValueEditor, Label } from "@checkstack/ui";
import type { CustomFieldRow } from "./environment-fields.logic";

interface CustomFieldsEditorProps {
  /** The editable rows (controlled). Owned by the parent editor's state. */
  fields: CustomFieldRow[];
  /** Called with the next rows on any add/edit/remove. */
  onChange: (next: CustomFieldRow[]) => void;
  /** Helper text under the label explaining where the fields surface. */
  description: React.ReactNode;
}

/**
 * Free-form key/value custom fields of a system or environment, rendered with
 * the shared key-value editor (the renderer of `field.keyValue`), so custom
 * fields look and validate like every other key-value field: a repeated key
 * is flagged on its row. Controlled: the parent serializes (`rowsToMetadata`)
 * and blocks the save on a repeated key (`hasDuplicateKeys`).
 */
export const CustomFieldsEditor: React.FC<CustomFieldsEditorProps> = ({
  fields,
  onChange,
  description,
}) => {
  const id = React.useId();
  return (
    <div className="space-y-2">
      <Label id={`${id}-label`}>Custom fields</Label>
      <div className="text-xs text-muted-foreground">{description}</div>
      <div role="group" aria-labelledby={`${id}-label`}>
        <KeyValueEditor
          id={`${id}-fields`}
          value={fields}
          onChange={onChange}
          keyLabel="Field key"
          valueLabel="Field value"
          keyPlaceholder="key"
          valuePlaceholder="value"
          addLabel="Add field"
          emptyText="No custom fields yet."
        />
      </div>
    </div>
  );
};
