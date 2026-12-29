import React from "react";
import type { JsonSchema } from "../DynamicForm/types";
import {
  EditorBody,
  EditorSaveBar,
  EditorSection,
  useEditorSections,
  useSaveShortcut,
  type EditorIssue,
  type EditorSaveBarProps,
  type EditorSectionDef,
} from "../EditorPage";
import { FormError } from "../FormError";
import { OnOffBadge } from "../OnOffBadge";
import { PageLayout, type PageAccess } from "../PageLayout";
import { Toggle } from "../Toggle";
import { ConnectionTestPanel, type ConnectionTestPanelProps } from "./ConnectionTestPanel";
import { ConnectorTypePicker, type ConnectorTypePickerProps } from "./ConnectorTypePicker";
import { SchemaFormSections, useSchemaFormSections, type SchemaFormSectionsProps } from "./SchemaFormSections";
import {
  CONNECTOR_SECTION_IDS,
  connectorSectionDefs,
  connectorSetupIssues,
  connectorTypeAnchor,
  statusSummary,
} from "./connector-setup.logic";
import { Label } from "../Label";

/**
 * The state of a connector setup page: its sections (Type, the schema's, any
 * extra ones, Test, Status), the save-blocking issues mapped to them, and the
 * `useEditorSections` state (expanded, scrollspy, `jumpTo`). Pass the result
 * to `ConnectorSetupLayout`, or use it directly with `EditorBody`.
 */
export function useConnectorSetup({
  prefix,
  mode,
  schema,
  value,
  stored,
  keptSecrets,
  idPrefix,
  typeId,
  typeTitle,
  leadSections,
  extraSections,
  extraIssues,
  hasTest = false,
  hasStatus = false,
}: {
  /** Anchor prefix of the page's sections, unique per editor (e.g. "ch"). */
  prefix: string;
  mode: "create" | "edit";
  /** The chosen type's config schema (undefined until a type is chosen). */
  schema: JsonSchema | undefined;
  value: Record<string, unknown>;
  /** The saved config being edited (see `prepareConfigSubmit`). */
  stored?: Record<string, unknown>;
  keptSecrets?: readonly string[];
  /** The `idPrefix` of the section forms (field ids are `<idPrefix>-<key>`). */
  idPrefix: string;
  /** The chosen type id; create mode blocks the save while it is undefined. */
  typeId: string | undefined;
  /** The type section's title, when "Type" says too little. Default "Type". */
  typeTitle?: string;
  /** Custom sections that lead the page, after "Type" and before the schema's (e.g. "Before you start"). */
  leadSections?: ReadonlyArray<EditorSectionDef>;
  /** Custom sections, placed after the schema's and before "Test". */
  extraSections?: ReadonlyArray<EditorSectionDef>;
  /** Blockers the page adds (e.g. a missing name). */
  extraIssues?: ReadonlyArray<EditorIssue>;
  hasTest?: boolean;
  hasStatus?: boolean;
}) {
  const form = useSchemaFormSections({
    schema,
    value,
    stored,
    idPrefix,
    ...(keptSecrets ? { keptSecrets } : {}),
  });
  const sectionDefs = React.useMemo(
    () =>
      connectorSectionDefs({
        mode,
        schemaSections: form.sectionDefs,
        ...(typeTitle ? { typeTitle } : {}),
        ...(leadSections ? { leadSections } : {}),
        ...(extraSections ? { extraSections } : {}),
        hasTest,
        hasStatus,
      }),
    [mode, typeTitle, form.sectionDefs, leadSections, extraSections, hasTest, hasStatus],
  );
  const issues = connectorSetupIssues({
    mode,
    typeChosen: typeId !== undefined,
    prefix,
    schemaIssues: form.issues,
    ...(extraIssues ? { extraIssues } : {}),
  });
  const editor = useEditorSections<string>({ prefix, sections: sectionDefs, issues });

  return { prefix, mode, editor, issues, sections: form.sections, sectionDefs };
}

export type ConnectorSetup = ReturnType<typeof useConnectorSetup>;

interface ConnectorSetupLayoutBaseProps {
  title: string;
  subtitle?: string;
  /** From `useConnectorSetup`. */
  setup: ConnectorSetup;
  /** The "Type" section (create only): the type picker. */
  type?: Pick<ConnectorTypePickerProps, "options" | "value" | "onValueChange" | "ariaLabel"> & {
    description?: string;
  };
  /** Custom sections before the schema's (register them via `leadSections`). */
  lead?: React.ReactNode;
  /** The schema sections' form (see `SchemaFormSections`). */
  form: Omit<SchemaFormSectionsProps, "sectionProps" | "idPrefix"> & { idPrefix: string };
  /** Custom sections, rendered after the schema's (register them via `extraSections`). */
  children?: React.ReactNode;
  /** The "Test" section; omit for a type that cannot be tested. */
  test?: ConnectionTestPanelProps & { description?: string };
  /** The "Status" section: an enable toggle. Omit when the item has no on/off. */
  status?: {
    enabled: boolean;
    onEnabledChange: (enabled: boolean) => void;
    /** Name of the switch, e.g. "Use this channel". Beside it stands "On" or "Off". */
    label: string;
    /** What on and off do. */
    description?: string;
    disabled?: boolean;
  };
  /** A save failure that belongs to no field. */
  formError?: string;
  /** The sticky save bar (mode, issues and jumping come from `setup`). */
  saveBar: Omit<EditorSaveBarProps, "mode" | "issues" | "onJump">;
}

/** The page's access verdict comes with its loading state (see `PageLayout`). */
export type ConnectorSetupLayoutProps = ConnectorSetupLayoutBaseProps & PageAccess;

/**
 * A connector setup page on the editor kit, in the standard order: Type
 * (create), the schema's sections, your own, Test, Status. Ctrl/Cmd+S saves.
 * A page that needs something different composes `useConnectorSetup`,
 * `EditorBody` and the pieces itself.
 */
export function ConnectorSetupLayout({
  title,
  subtitle,
  setup,
  type,
  lead,
  form,
  children,
  test,
  status,
  formError,
  saveBar,
  ...access
}: ConnectorSetupLayoutProps): React.ReactElement {
  const { editor, mode, prefix } = setup;
  const pickerValue = type?.value;
  const typeLabel = type?.options.find((option) => option.id === pickerValue)?.label;
  const save = () => {
    if (setup.issues.length > 0) {
      editor.jumpTo(setup.issues[0]!.anchor);
      return;
    }
    saveBar.onSave();
  };
  useSaveShortcut({ onSave: save, pending: saveBar.pending, ...(access.allowed === undefined ? {} : { enabled: access.allowed }) });
  const statusId = `${prefix}-status-toggle`;

  return (
    <PageLayout
      title={title}
      maxWidth="full"
      {...(subtitle ? { subtitle } : {})}
      {...access}
    >
      <EditorBody index={editor.indexProps}>
        {mode === "create" && type && (
          <EditorSection
            {...editor.sectionProps(CONNECTOR_SECTION_IDS.type)}
            {...(type.description ? { description: type.description } : {})}
            summary={typeLabel ?? "Not chosen yet"}
          >
            <ConnectorTypePicker
              id={connectorTypeAnchor({ prefix })}
              options={type.options}
              value={type.value}
              {...(type.onValueChange ? { onValueChange: type.onValueChange } : {})}
              {...(type.ariaLabel ? { ariaLabel: type.ariaLabel } : {})}
            />
          </EditorSection>
        )}

        {lead}

        <SchemaFormSections {...form} sectionProps={editor.sectionProps} />

        {children}

        {test && (
          <EditorSection
            {...editor.sectionProps(CONNECTOR_SECTION_IDS.test)}
            description={test.description ?? "Run the connection with the settings above, before or after you save."}
            summary="Run a connection test"
          >
            <ConnectionTestPanel
              onTest={test.onTest}
              {...(test.disabled === undefined ? {} : { disabled: test.disabled })}
              {...(test.disabledReason ? { disabledReason: test.disabledReason } : {})}
              {...(test.idleHint ? { idleHint: test.idleHint } : {})}
              {...(test.resetKey === undefined ? {} : { resetKey: test.resetKey })}
            />
          </EditorSection>
        )}

        {status && (
          <EditorSection
            {...editor.sectionProps(CONNECTOR_SECTION_IDS.status)}
            summary={statusSummary({ enabled: status.enabled })}
          >
            <div className="flex items-start justify-between gap-4">
              <Label htmlFor={statusId} className="font-normal leading-normal min-w-0 text-sm">
                <span className="block">{status.label}</span>
                {status.description && (
                  <span className="mt-0.5 block text-xs text-muted-foreground">{status.description}</span>
                )}
              </Label>
              <div className="flex shrink-0 items-center gap-2">
                <OnOffBadge on={status.enabled} />
                <Toggle
                  id={statusId}
                  checked={status.enabled}
                  onCheckedChange={status.onEnabledChange}
                  {...(status.disabled === undefined ? {} : { disabled: status.disabled })}
                />
              </div>
            </div>
          </EditorSection>
        )}

        <FormError>{formError}</FormError>

        <EditorSaveBar
          {...saveBar}
          mode={mode}
          issues={setup.issues}
          onSave={save}
          onJump={editor.jumpTo}
        />
      </EditorBody>
    </PageLayout>
  );
}
