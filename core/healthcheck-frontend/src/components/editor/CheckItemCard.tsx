import React from "react";
import type { CollectorConfigEntry, CollectorDto } from "@checkstack/healthcheck-common";
import {
  Button,
  DynamicForm,
  healthcheckScriptContext,
  listSecretFieldKeys,
  type ResultPick,
  type TemplateCompletionProvider,
} from "@checkstack/ui";
import { useScriptPackageTypeAcquisition, useSdkTypeInjection } from "@checkstack/script-packages-frontend";
import { useSecretNames } from "@checkstack/secrets-frontend";
import { Trash2 } from "lucide-react";
import { createCollectorScriptTestRenderer } from "./CollectorScriptTestRenderer";
import { scriptTestPickForEntry } from "./test-now.logic";

export interface CheckItemCardProps {
  /**
   * A value picked in this item's script test panel, already aimed at this
   * item (`sectionId` = the entry id). Omit to make the panel not pickable.
   */
  onPick?: (pick: ResultPick) => void;
  entry: CollectorConfigEntry;
  collectorDef: CollectorDto | undefined;
  /**
   * Edit: this entry's secret keys that HAVE a stored value. A blank secret
   * input then means "keep it". `undefined` (older backend) marks every
   * schema secret keep-existing; create passes `[]`.
   */
  storedSecretKeys: string[] | undefined;
  onConfigChange: (config: Record<string, unknown>) => void;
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
}

/**
 * One check item (collector) of "What to check": its config form with
 * script context, secrets, package types and the script test. Its rules
 * live in the Rules section.
 */
export function CheckItemCard({
  entry,
  onPick,
  collectorDef,
  storedSecretKeys,
  onConfigChange,
  onValidChange,
  onRemove,
  removable,
  readOnly,
  showInlineErrors,
  templatePreviewContext,
  templateCompletionProvider,
  resolversDependencyKey,
}: CheckItemCardProps): React.ReactElement {
  // The page's pick handler is new every render; read it through a ref so the
  // script editor's renderer stays stable.
  const onPickRef = React.useRef(onPick);
  onPickRef.current = onPick;
  const hasPick = onPick !== undefined;
  const scriptTestRenderer = React.useMemo(
    () =>
      createCollectorScriptTestRenderer({
        config: entry.config,
        ...(hasPick && !readOnly
          ? { onPick: (pick: ResultPick) => onPickRef.current?.(scriptTestPickForEntry({ pick, entryId: entry.id })) }
          : {}),
      }),
    [entry.config, entry.id, readOnly, hasPick],
  );
  const { acquireTypes, acquireResetKey, importablePackages } = useScriptPackageTypeAcquisition();
  const { sdkTypes, sdkTypesResetKey } = useSdkTypeInjection();
  const { secretNames } = useSecretNames();
  // Report through a ref: the parent's callback is new every render.
  const onValidChangeRef = React.useRef(onValidChange);
  onValidChangeRef.current = onValidChange;
  const reportValid = React.useCallback((valid: boolean) => onValidChangeRef.current(valid), []);
  // An item without a config schema is always valid.
  React.useEffect(() => {
    if (!collectorDef?.configSchema) reportValid(true);
  }, [collectorDef?.configSchema, reportValid]);

  const scriptContext = collectorDef
    ? healthcheckScriptContext({
        collectorConfigSchema: collectorDef.configSchema,
        customEnv: entry.config.env,
        secretEnv: entry.config.secretEnv,
      })
    : undefined;

  return (
    <article
      id={`hc-item-${entry.id}`}
      aria-label={collectorDef?.displayName ?? entry.collectorId}
      className="scroll-mt-20 space-y-4 rounded-md border border-border bg-surface-inset p-4"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{collectorDef?.displayName ?? entry.collectorId}</h3>
          {collectorDef?.description && <p className="text-xs text-muted-foreground">{collectorDef.description}</p>}
          {!collectorDef && (
            <p className="text-xs text-status-down-text">
              This check item&apos;s plugin is not installed. Remove it or install the plugin.
            </p>
          )}
        </div>
        {removable && !readOnly && (
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0 text-destructive hover:text-destructive"
            onClick={onRemove}
            aria-label={`Remove ${collectorDef?.displayName ?? entry.collectorId}`}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </header>
      {collectorDef?.configSchema && scriptContext && (
        <fieldset disabled={readOnly} className="min-w-0">
          <DynamicForm
            schema={collectorDef.configSchema}
            value={entry.config}
            onChange={onConfigChange}
            onValidChange={reportValid}
            showInlineErrors={showInlineErrors}
            idPrefix={`hc-item-${entry.id}`}
            templatePreviewContext={templatePreviewContext}
            resolversDependencyKey={resolversDependencyKey}
            {...scriptContext}
            // After the script context: the `environment.* / check.* / system.*`
            // completion is wired ONLY to `x-templatable` fields.
            templateCompletionProvider={templateCompletionProvider}
            templatableFieldsOnly
            scriptTestRenderer={scriptTestRenderer}
            secretNames={secretNames}
            keepExistingSecretFields={storedSecretKeys ?? listSecretFieldKeys(collectorDef.configSchema)}
            acquireTypes={acquireTypes}
            acquireResetKey={acquireResetKey}
            sdkTypes={sdkTypes}
            sdkTypesResetKey={sdkTypesResetKey}
            importablePackages={importablePackages}
          />
        </fieldset>
      )}
    </article>
  );
}
