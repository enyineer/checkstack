import React from "react";
import {
  CopyableValue,
  FormError,
  KeyValueEditor,
  useDisclosure,
} from "@checkstack/ui";
import { ChevronRight } from "lucide-react";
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
 * is flagged on its row. Below the rows, a disclosure lists the references
 * (with a copy button) health-check settings can use to read each field. Controlled:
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
  const howTo = useDisclosure();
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
        <div className="rounded-md border border-border bg-surface-inset px-3 py-2 text-sm">
          <button
            {...howTo.triggerProps}
            className="inline-flex items-center gap-1 text-sm font-medium text-foreground hover:underline"
          >
            <ChevronRight
              className={`h-4 w-4 transition-transform ${howTo.open ? "rotate-90" : ""}`}
              aria-hidden="true"
            />
            How to use these in a health check
          </button>
          <div {...howTo.panelProps} className="mt-2 space-y-2">
            <p className="text-muted-foreground">
              Type a field&apos;s reference into a health check setting, for
              example its URL, and each system or environment fills in its own
              value.
            </p>
            <ul className="space-y-1.5">
              {references.map((reference) => (
                <li key={reference}>
                  <CopyableValue value={reference} label="Reference" />
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
