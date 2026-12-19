import React from "react";
import { FormError, KeyValueEditor } from "@checkstack/ui";
import type { CustomFieldRow } from "./environment-fields.logic";
import {
  customFieldReferences,
  type CustomFieldScope,
} from "./catalog-editor-page.logic";

interface CustomFieldsEditorProps {
  /** DOM id of the editor: the jump target of a custom-field issue. */
  id: string;
  /** The editable rows (controlled). Owned by the parent editor's state. */
  fields: CustomFieldRow[];
  /** Called with the next rows on any add/edit/remove. */
  onChange: (next: CustomFieldRow[]) => void;
  /** Which template namespace the fields are read through (for the preview). */
  scope: CustomFieldScope;
  /** The inline save blocker (a repeated key), shown once the user tried to save. */
  error?: string;
}

/**
 * Free-form key/value custom fields of a system or environment, rendered with
 * the shared key-value editor (the renderer of `field.keyValue`), so custom
 * fields look and validate like every other key-value field: a repeated key
 * is flagged on its row. Below the rows, an inline preview lists the template
 * expressions health-check settings can use to read each field. Controlled:
 * the parent serializes (`catalogDraftPayload`) and blocks the save on a
 * repeated key. The heading and description come from the editor section.
 */
export const CustomFieldsEditor: React.FC<CustomFieldsEditorProps> = ({
  id,
  fields,
  onChange,
  scope,
  error,
}) => {
  const references = customFieldReferences({ fields, scope });
  return (
    <div id={id} className="space-y-3">
      <div role="group" aria-label="Custom fields">
        <KeyValueEditor
          id={`${id}-rows`}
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
      <FormError>{error}</FormError>
      {references.length > 0 && (
        <div className="rounded-md border border-border bg-surface-inset px-3 py-2 text-xs">
          <p className="text-muted-foreground">Use in health-check settings as:</p>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {references.map((reference) => (
              <li key={reference}>
                <code className="font-mono">{reference}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
