import React from "react";
import { FormError, Input, Label, Textarea } from "@checkstack/ui";
import type { CatalogDraft, CatalogFieldAnchors } from "./catalog-editor-page.logic";

/**
 * Name and description of a system or environment, shared by the "New
 * system" page, the system Settings tab and the environment editor page. The
 * name input's id is the jump target of a missing-name issue.
 */
export const CatalogBasicsFields: React.FC<{
  anchors: CatalogFieldAnchors;
  /** Prefix of the description input's id (e.g. `system` -> `system-description`). */
  prefix: string;
  draft: CatalogDraft;
  onChange: (patch: Partial<CatalogDraft>) => void;
  /** Inline name error, shown once the user tried to save. */
  nameError?: string;
  namePlaceholder: string;
  descriptionPlaceholder: string;
  disabled?: boolean;
}> = ({
  anchors,
  prefix,
  draft,
  onChange,
  nameError,
  namePlaceholder,
  descriptionPlaceholder,
  disabled,
}) => (
  <>
    <div className="space-y-2">
      <Label htmlFor={anchors.name} required>
        Name
      </Label>
      <Input
        id={anchors.name}
        placeholder={namePlaceholder}
        value={draft.name}
        disabled={disabled}
        onChange={(event) => onChange({ name: event.target.value })}
        aria-invalid={nameError ? true : undefined}
        aria-describedby={nameError ? `${anchors.name}-error` : undefined}
      />
      <FormError id={`${anchors.name}-error`}>{nameError}</FormError>
    </div>
    <div className="space-y-2">
      <Label htmlFor={`${prefix}-description`}>Description (optional)</Label>
      <Textarea
        id={`${prefix}-description`}
        placeholder={descriptionPlaceholder}
        value={draft.description}
        disabled={disabled}
        rows={3}
        onChange={(event) => onChange({ description: event.target.value })}
      />
    </div>
  </>
);
