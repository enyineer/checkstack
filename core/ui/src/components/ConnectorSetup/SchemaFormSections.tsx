import React from "react";
import { DynamicForm } from "../DynamicForm/DynamicForm";
import { useAjvReady } from "../DynamicForm/ajv-loader";
import type { FieldErrorMap } from "../DynamicForm/validation.logic";
import type { DynamicFormProps, JsonSchema, OptionsResolver } from "../DynamicForm/types";
import { EditorSection, type EditorSectionDef, type EditorSectionProps } from "../EditorPage";
import {
  mergeSectionValue,
  schemaSectionIssues,
  schemaSectionSummary,
  splitSchemaSections,
  type SchemaFormSection,
} from "./schema-sections.logic";

/**
 * The editor sections a config schema yields, for a page to feed
 * `useEditorSections` / `EditorBody`'s required `index`: one def per section
 * (in order), the sections themselves and the save-blocking issues, each
 * mapped to the section that holds the field. Memoised on `schema`, so pass
 * a stable schema.
 */
export function useSchemaFormSections({
  schema,
  value,
  stored,
  keptSecrets,
  idPrefix,
}: {
  schema: JsonSchema | undefined;
  value: Record<string, unknown>;
  /** The saved config being edited (see `prepareConfigSubmit`). */
  stored?: Record<string, unknown>;
  /** Secret keys whose stored value a blank input keeps (edit mode). */
  keptSecrets?: readonly string[];
  /** The `idPrefix` the section forms get (field ids are `<idPrefix>-<key>`). */
  idPrefix: string;
}) {
  // `issues` below validate against the JSON Schema with lazily loaded Ajv.
  useAjvReady();
  const sections = React.useMemo(() => (schema ? splitSchemaSections({ schema }) : []), [schema]);
  const sectionDefs = React.useMemo<EditorSectionDef[]>(
    () => sections.map((section) => ({ id: section.id, title: section.title })),
    [sections],
  );
  const issues = schemaSectionIssues({ sections, value, stored, idPrefix, ...(keptSecrets ? { keptSecrets } : {}) });
  return { sections, sectionDefs, issues };
}

export interface SchemaFormSectionsProps {
  schema: JsonSchema;
  value: Record<string, unknown>;
  onValueChange: (value: Record<string, unknown>) => void;
  /**
   * Defaults a section form fills in (see `DynamicForm`): apply the function
   * to the draft AND to the value the page compares it with, so an opened page
   * is not "changed". `useEditorForm().fillDefaults` does both.
   */
  onDefaultsFilled: DynamicFormProps["onDefaultsFilled"];
  /** Server-side field errors (see `configSaveErrors`), keyed by field path. */
  errors?: FieldErrorMap;
  /** Prefix of the field DOM ids (`<idPrefix>-<key>`). */
  idPrefix: string;
  optionsResolvers?: Record<string, OptionsResolver>;
  /** Secret keys whose stored value a blank input keeps (edit mode). */
  keptSecrets?: readonly string[];
  /** Replace a section's collapsed one-line summary, by section id. */
  summaries?: Readonly<Record<string, string>>;
  /**
   * The page's `useEditorSections(...).sectionProps`: anchor, title,
   * expanded state and issue count of each section.
   */
  sectionProps: (id: string) => Omit<EditorSectionProps, "children">;
  /** Remount the section forms (a type change or a discard re-seeds defaults). */
  resetKey?: string | number;
}

/**
 * One `EditorSection` per section of the config schema, each holding a
 * `DynamicForm` of just its own fields. Two section forms never overwrite
 * each other (`mergeSectionValue`), and field errors render inline on the
 * field. Pair it with `useSchemaFormSections` for the page's section defs and
 * issues.
 */
export function SchemaFormSections({
  schema,
  value,
  onValueChange,
  onDefaultsFilled,
  errors,
  idPrefix,
  optionsResolvers,
  keptSecrets,
  summaries,
  sectionProps,
  resetKey = 0,
}: SchemaFormSectionsProps): React.ReactElement {
  const sections = React.useMemo(() => splitSchemaSections({ schema }), [schema]);
  // Section forms call `onChange` with a value derived from the render they
  // saw; merging against the latest value keeps parallel edits apart.
  const latest = React.useRef(value);
  latest.current = value;
  const change = (section: SchemaFormSection, next: Record<string, unknown>) => {
    const merged = mergeSectionValue({ previous: latest.current, next, keys: section.keys });
    latest.current = merged;
    onValueChange(merged);
  };
  return (
    <>
      {sections.map((section) => (
        <EditorSection
          key={section.id}
          {...sectionProps(section.id)}
          {...(section.description ? { description: section.description } : {})}
          summary={summaries?.[section.id] ?? schemaSectionSummary({ section, value, ...(keptSecrets ? { keptSecrets } : {}) })}
        >
          <DynamicForm
            key={`${section.id}-${resetKey}`}
            schema={section.schema}
            value={value}
            onValueChange={(next) => change(section, next)}
            onDefaultsFilled={onDefaultsFilled}
            {...(errors ? { fieldErrors: errors } : {})}
            {...(keptSecrets ? { keepExistingSecretFields: [...keptSecrets] } : {})}
            {...(optionsResolvers ? { optionsResolvers } : {})}
            idPrefix={idPrefix}
          />
        </EditorSection>
      ))}
    </>
  );
}
