import React from "react";
import {
  CollectorEditorHostProvider,
  type CollectorConfigEntry,
  type CollectorDto,
  type CollectorTestState,
} from "@checkstack/healthcheck-common";
import {
  Button,
  DynamicForm,
  FormError,
  healthcheckScriptContext,
  listSecretFieldKeys,
  Panel,
  Subheading,
  type DynamicFormProps,
  type FormPart,
  type TemplateCompletionProvider,
} from "@checkstack/ui";
import { useScriptPackageTypeAcquisition, useSdkTypeInjection } from "@checkstack/script-packages-frontend";
import { useSecretNames } from "@checkstack/secrets-frontend";
import { Trash} from "lucide-react";
import { RuleEditor } from "../rules/RuleEditor";

export interface CheckItemCardProps {
  /**
   * Which fields to show: `essential` (the card: header plus the fields the
   * user must fill; reports validity for the WHOLE item) or `rest` (every
   * other field, for the page's one "More options"). Default `essential`.
   */
  part?: FormPart;
  entry: CollectorConfigEntry;
  collectorDef: CollectorDto | undefined;
  /**
   * Edit: this entry's secret keys that HAVE a stored value. A blank secret
   * input then means "keep it". `undefined` (older backend) marks every
   * schema secret keep-existing; create passes `[]`.
   */
  storedSecretKeys: string[] | undefined;
  onConfigChange: (config: Record<string, unknown>) => void;
  /** Defaults the form fills in: for the draft and the saved check. */
  onDefaultsFilled: DynamicFormProps["onDefaultsFilled"];
  onValidChange: (valid: boolean) => void;
  onRemove: () => void;
  /** Hide "Remove" (the only item, or read-only). */
  removable: boolean;
  readOnly: boolean;
  showInlineErrors: boolean;
  templatePreviewContext?: Record<string, unknown>;
  templateCompletionProvider?: TemplateCompletionProvider;
  /** Fingerprint of the strategy config, so cross-form pickers re-fetch. */
  resolversDependencyKey: string;
  /**
   * Test now as this item's field editors see it (a multi-step editor shows
   * each step's result and runs the flow up to a step). Omit where there is
   * no test panel.
   */
  test?: CollectorTestState;
  /** Why this server cannot run the item's check type, if it cannot. */
  unavailableReason?: string;
}

/**
 * One check item (collector) of "What to check": its config form with
 * script context, secrets and package types. Its rules live in the Rules
 * section; a script is tried with the page's one test panel ("Test now").
 */
export function CheckItemCard({
  part = "essential",
  entry,
  collectorDef,
  storedSecretKeys,
  onConfigChange,
  onDefaultsFilled,
  onValidChange,
  onRemove,
  removable,
  readOnly,
  showInlineErrors,
  templatePreviewContext,
  templateCompletionProvider,
  resolversDependencyKey,
  test,
  unavailableReason,
}: CheckItemCardProps): React.ReactElement {
  const { acquireTypes, acquireResetKey, importablePackages } = useScriptPackageTypeAcquisition();
  const { sdkTypes, sdkTypesResetKey } = useSdkTypeInjection();
  const { secretNames } = useSecretNames();
  // Report through a ref: the parent's callback is new every render.
  const onValidChangeRef = React.useRef(onValidChange);
  onValidChangeRef.current = onValidChange;
  const reportValid = React.useCallback((valid: boolean) => onValidChangeRef.current(valid), []);
  // An item without a config schema is always valid.
  React.useEffect(() => {
    if (part === "essential" && !collectorDef?.configSchema) reportValid(true);
  }, [part, collectorDef?.configSchema, reportValid]);

  const scriptContext = collectorDef
    ? healthcheckScriptContext({
        collectorConfigSchema: collectorDef.configSchema,
        customEnv: entry.config.env,
        secretEnv: entry.config.secretEnv,
      })
    : undefined;
  const label = collectorDef?.displayName ?? "Unknown check item";

  const editorHost = React.useMemo(
    () =>
      test
        ? {
            entryId: entry.id,
            test,
            RuleEditor,
            showAllIssues: showInlineErrors,
            ...(unavailableReason ? { unavailableReason } : {}),
          }
        : undefined,
    [entry.id, test, showInlineErrors, unavailableReason],
  );

  const form =
    collectorDef?.configSchema && scriptContext ? (
      <fieldset disabled={readOnly} className="min-w-0">
        <DynamicForm
          schema={collectorDef.configSchema}
          value={entry.config}
          onValueChange={onConfigChange}
          onDefaultsFilled={onDefaultsFilled}
          // Validity covers the whole item: report it once, from the card.
          {...(part === "essential" ? { onValidChange: reportValid } : {})}
          part={part}
          revealAllErrors={showInlineErrors}
          idPrefix={`hc-item-${entry.id}`}
          templatePreviewContext={templatePreviewContext}
          resolversDependencyKey={resolversDependencyKey}
          {...scriptContext}
          // After the script context: the `environment.* / check.* / system.*`
          // completion is wired ONLY to `x-templatable` fields.
          templateCompletionProvider={templateCompletionProvider}
          templatableFieldsOnly
          secretNames={secretNames}
          keepExistingSecretFields={storedSecretKeys ?? listSecretFieldKeys(collectorDef.configSchema)}
          acquireTypes={acquireTypes}
          acquireResetKey={acquireResetKey}
          sdkTypes={sdkTypes}
          sdkTypesResetKey={sdkTypesResetKey}
          importablePackages={importablePackages}
        />
      </fieldset>
    ) : null;
  const fields =
    form && editorHost ? (
      <CollectorEditorHostProvider value={editorHost}>{form}</CollectorEditorHostProvider>
    ) : (
      form
    );

  if (part === "rest") {
    return (
      <div className="space-y-3">
        <Subheading headingLevel={4}>{label}</Subheading>
        {fields}
      </div>
    );
  }

  return (
    <Panel
      as="section"
      surface="inset"
      padding="lg"
      id={`hc-item-${entry.id}`}
      aria-label={label}
      className="scroll-mt-20 space-y-4"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Subheading>{label}</Subheading>
          {collectorDef?.description && <p className="text-xs text-muted-foreground">{collectorDef.description}</p>}
          {!collectorDef && (
            <FormError className="text-xs">
              This check item&apos;s plugin is not installed. Remove it or install the plugin.
            </FormError>
          )}
        </div>
        {removable && !readOnly && (
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0 text-destructive hover:text-destructive"
            onClick={onRemove}
            aria-label={`Remove ${label}`}
          >
            <Trash className="h-4 w-4" />
          </Button>
        )}
      </header>
      {fields}
    </Panel>
  );
}
