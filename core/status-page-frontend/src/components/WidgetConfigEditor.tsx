import React, { Suspense, useMemo } from "react";
import { useSlotExtensions } from "@checkstack/frontend-api";
import {
  DynamicForm,
  FormError,
  LoadingSpinner,
  type JsonSchema,
} from "@checkstack/ui";
import {
  StatusWidgetEditorPartSlot,
  widgetEditorPartIdsOf,
  type StatusPageScopeGroup,
  type StatusPageScopeSystem,
  type WidgetTypeDescriptor,
} from "@checkstack/status-page-common";
import {
  BLOCK_ERROR_KEY,
  hasConfigFields,
  schemaWithoutKeys,
} from "./widget-config.logic";

export interface WidgetConfigEditorProps {
  /** The widget type of the block; undefined when it is no longer registered. */
  descriptor: WidgetTypeDescriptor | undefined;
  config: Record<string, unknown>;
  onChange: (config: Record<string, unknown>) => void;
  /** Systems and groups the caller may put on the page. */
  scope: { systems: StatusPageScopeSystem[]; groups: StatusPageScopeGroup[] };
  /** Inline errors by config path ({@link BLOCK_ERROR_KEY} for the block). */
  errors: Readonly<Record<string, string>>;
  /** Unique per block, for DOM ids. */
  idPrefix: string;
  /** The owning plugin links to where this widget's content is managed. */
  hasManageLink?: boolean;
}

/**
 * Edits one block's config from its widget's served config schema: the
 * editor parts the schema declares (contributed through
 * `StatusWidgetEditorPartSlot`, e.g. the event-feed scope tree) and the shared
 * field form for every other key. A widget contributed by any plugin gets its
 * editor this way; nothing here knows a widget id.
 */
export const WidgetConfigEditor: React.FC<WidgetConfigEditorProps> = ({
  descriptor,
  config,
  onChange,
  scope,
  errors,
  idPrefix,
  hasManageLink = false,
}) => {
  const partExtensions = useSlotExtensions(StatusWidgetEditorPartSlot);
  const configSchema = descriptor?.configSchema;
  const parts = useMemo(() => {
    if (!configSchema) return [];
    return widgetEditorPartIdsOf(configSchema).flatMap((partId) => {
      const extension = partExtensions.find(
        (candidate) => candidate.metadata?.partId === partId,
      );
      return extension?.metadata ? [{ extension, keys: extension.metadata.keys }] : [];
    });
  }, [configSchema, partExtensions]);
  const formSchema = useMemo(
    () =>
      configSchema
        ? (schemaWithoutKeys({
            schema: configSchema,
            keys: parts.flatMap((part) => part.keys),
          }) as JsonSchema)
        : undefined,
    [configSchema, parts],
  );

  const blockError = errors[BLOCK_ERROR_KEY];
  if (!descriptor || !formSchema) {
    return (
      <FormError className="text-xs">
        {blockError ??
          "This widget type is no longer available. Remove the block or install the plugin that provides it."}
      </FormError>
    );
  }

  const showForm = hasConfigFields({ ...formSchema });
  return (
    <div className="space-y-4">
      {blockError && <FormError className="text-xs">{blockError}</FormError>}
      {parts.map(({ extension }) => {
        const Part = extension.component;
        if (!Part) return null;
        return (
          <Suspense key={extension.id} fallback={<LoadingSpinner />}>
            <Part
              value={config}
              onChange={(slice) => onChange({ ...config, ...slice })}
              scope={scope}
              errors={errors}
              idPrefix={idPrefix}
            />
          </Suspense>
        );
      })}
      {showForm && (
        <DynamicForm
          schema={formSchema}
          value={config}
          onValueChange={onChange}
          // The page fills a stored block before it compares (`withWidgetDefaults`);
          // this is for a block just added.
          onDefaultsFilled={(fill) => onChange(fill(config))}
          fieldErrors={errors}
          idPrefix={idPrefix}
        />
      )}
      {!showForm && parts.length === 0 && !hasManageLink && (
        <p className="text-xs text-muted-foreground">
          This block has no settings.
        </p>
      )}
    </div>
  );
};
