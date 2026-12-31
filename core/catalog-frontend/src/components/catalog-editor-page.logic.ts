import { buildClonedName } from "@checkstack/common";
import type { EditorIssue } from "@checkstack/ui";
import { deriveCatalogEditorErrors } from "./catalog-editor.logic";
import {
  metadataToRows,
  rowsToMetadata,
  type CustomFieldRow,
} from "./environment-fields.logic";

/**
 * DOM-free model of the full-page catalog editors (the "New system" page, the
 * system Settings tab's About editor and the environment editor page): the
 * draft, what blocks the save, what the save will do, and the payload.
 */

/** What a catalog identity editor is doing. A clone is a create seeded from a source. */
export type CatalogEditorMode = "create" | "edit" | "clone";

/** The editable identity of a system or environment. */
export interface CatalogDraft {
  name: string;
  description: string;
  fields: CustomFieldRow[];
}

/** The stored record a draft is seeded from. */
export interface CatalogDraftSource {
  name: string;
  description?: string | null;
  metadata?: Record<string, unknown> | null;
}

export const EMPTY_CATALOG_DRAFT: CatalogDraft = {
  name: "",
  description: "",
  fields: [],
};

/** Whether the editor saves through the CREATE path (create and clone). */
export function isCreateMode({ mode }: { mode: CatalogEditorMode }): boolean {
  return mode !== "edit";
}

/**
 * The draft an editor starts from. A clone gets a suffixed name so it cannot be
 * confused with, or saved over, its source.
 */
export function draftFromSource({
  source,
  mode,
}: {
  source: CatalogDraftSource | undefined;
  mode: CatalogEditorMode;
}): CatalogDraft {
  if (!source) return EMPTY_CATALOG_DRAFT;
  return {
    name: mode === "clone" ? buildClonedName({ name: source.name }) : source.name,
    description: source.description ?? "",
    fields: metadataToRows(source.metadata),
  };
}

/** Whether `draft` differs from `baseline` in anything the save would write. */
export function isDraftDirty({
  draft,
  baseline,
}: {
  draft: CatalogDraft;
  baseline: CatalogDraft;
}): boolean {
  return (
    draft.name !== baseline.name ||
    draft.description !== baseline.description ||
    JSON.stringify(draft.fields) !== JSON.stringify(baseline.fields)
  );
}

/** DOM ids of an editor's fields: the jump targets of its issues. */
export interface CatalogFieldAnchors {
  name: string;
  fields: string;
}

export function catalogFieldAnchors({ prefix }: { prefix: string }): CatalogFieldAnchors {
  return { name: `${prefix}-name`, fields: `${prefix}-fields` };
}

/**
 * What blocks the save, as editor issues: a missing name and a repeated custom
 * field key. Same messages as the inline field errors (`deriveCatalogEditorErrors`).
 */
export function catalogDraftIssues<Section extends string>({
  draft,
  anchors,
  sections,
}: {
  draft: CatalogDraft;
  anchors: CatalogFieldAnchors;
  /** The section each field lives in. */
  sections: { name: Section; fields: Section };
}): EditorIssue<Section>[] {
  const errors = deriveCatalogEditorErrors({ name: draft.name, fields: draft.fields });
  const issues: EditorIssue<Section>[] = [];
  if (errors.name) {
    issues.push({ section: sections.name, anchor: anchors.name, message: errors.name });
  }
  if (errors.fields) {
    issues.push({
      section: sections.fields,
      anchor: anchors.fields,
      message: "Remove the repeated custom field key.",
    });
  }
  return issues;
}

/**
 * The create body of a draft (trimmed name, empty description omitted). Pass the
 * record the draft was seeded from, so untouched custom fields keep their type.
 */
export function catalogDraftPayload({
  draft,
  source,
}: {
  draft: CatalogDraft;
  source?: CatalogDraftSource;
}): {
  name: string;
  description?: string;
  metadata: Record<string, unknown>;
} {
  const description = draft.description.trim();
  return {
    name: draft.name.trim(),
    ...(description === "" ? {} : { description }),
    metadata: rowsToMetadata(draft.fields, source?.metadata),
  };
}

/**
 * The update body of a draft. An emptied description must CLEAR the stored one:
 * leaving it out means "unchanged", `null` means "clear". Custom fields are
 * sent only when they were edited.
 */
export function catalogUpdatePayload({
  draft,
  source,
}: {
  draft: CatalogDraft;
  source: CatalogDraftSource;
}) {
  const { metadata, ...payload } = catalogDraftPayload({ draft, source });
  const edited =
    JSON.stringify(draft.fields) !==
    JSON.stringify(metadataToRows(source.metadata));
  return {
    ...payload,
    description: payload.description ?? null,
    ...(edited ? { metadata } : {}),
  };
}

/** Which template namespace a custom field is read through. */
export type CustomFieldScope = "system" | "environment";

/**
 * The template expressions the draft's custom fields will be readable as, for
 * the inline preview under the fields (blank and repeated keys skipped).
 */
export function customFieldReferences({
  fields,
  scope,
}: {
  fields: ReadonlyArray<CustomFieldRow>;
  scope: CustomFieldScope;
}): string[] {
  const keys = new Set<string>();
  for (const row of fields) {
    const key = row.key.trim();
    if (key !== "") keys.add(key);
  }
  const prefix = scope === "system" ? "system.metadata" : "environment";
  return [...keys].map((key) => `{{ ${prefix}.${key} }}`);
}

/** One line for a collapsed custom-fields section or a save summary. */
export function customFieldsSummary({
  fields,
}: {
  fields: ReadonlyArray<CustomFieldRow>;
}): string {
  const count = Object.keys(rowsToMetadata(fields)).length;
  if (count === 0) return "No custom fields";
  return count === 1 ? "1 custom field" : `${count} custom fields`;
}

/**
 * The save-bar line for a system or environment editor. A name that is not
 * typed yet is never quoted as a placeholder: the line speaks of "a new
 * system" / "this system" instead.
 */
export function saveSummaryLine({
  mode,
  noun,
  name,
  fields,
}: {
  mode: "create" | "update";
  noun: "system" | "environment";
  name: string;
  fields: ReadonlyArray<CustomFieldRow>;
}): string {
  const trimmed = name.trim();
  const hasFields = Object.keys(rowsToMetadata(fields)).length > 0;
  // No fields is the normal case: saying so would only raise a question.
  const withFields = hasFields
    ? ` with ${customFieldsSummary({ fields })}`
    : "";
  if (mode === "create") {
    return trimmed === ""
      ? `Creates a new ${noun}${withFields}.`
      : `Creates "${trimmed}"${withFields}.`;
  }
  return trimmed === ""
    ? `Updates this ${noun}${withFields}.`
    : `Updates "${trimmed}"${withFields}.`;
}
