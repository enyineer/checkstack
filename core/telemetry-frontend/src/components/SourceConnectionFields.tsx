import { useMemo } from "react";
import { useApi, accessApiRef } from "@checkstack/frontend-api";
import { DynamicForm, FormError, type DynamicFormProps } from "@checkstack/ui";
import { satelliteAccess } from "@checkstack/satellite-common";
import type { SourceTypeDescriptor } from "@checkstack/telemetry-common";
import {
  asConfigSchema,
  hasEmptyConfigSchema,
  isPullType,
  isPushType,
  supportsSatellitePicker,
  type SourceEditorValues,
} from "../lib/source-form.logic";
import { SOURCE_FIELD_IDS } from "../lib/source-editor.logic";
import { TestConnectionButton } from "./TestConnectionButton";
import { RunFromSatelliteSelect } from "./RunFromSatelliteSelect";
import { PushSnippetsPanel } from "./PushSnippetsPanel";

export interface SourceConnectionFieldsProps {
  descriptor: SourceTypeDescriptor;
  values: SourceEditorValues;
  onChange: (patch: Partial<SourceEditorValues>) => void;
  /** Defaults the config form fills in: for the draft and the value it is compared with. */
  onConfigDefaultsFilled: DynamicFormProps["onDefaultsFilled"];
  /** Secret keys with stored values (edit) for keep-existing semantics. */
  keepExistingSecretFields?: string[];
  /** Existing source id, so "Test connection" can reuse stored secrets. */
  sourceId?: string;
  disabled?: boolean;
  /** Shown under the config form after a save attempt. */
  configError?: string;
  /** The config form's validity, for the save check. */
  onConfigValidChange?: (valid: boolean) => void;
}

/**
 * The source editor's Connection section: the type's config form (rendered
 * from its serialized `configSchema` with its field hints; a field that needs
 * its own control contributes a renderer through `FieldRendererSlot`), where a
 * pull source runs ("Run from"), and a dry-run "Test connection" for pull
 * types. A push type with nothing to configure shows its endpoints and shipper
 * snippets instead of an empty form.
 */
export function SourceConnectionFields({
  descriptor,
  values,
  onChange,
  onConfigDefaultsFilled,
  keepExistingSecretFields,
  sourceId,
  disabled,
  configError,
  onConfigValidChange,
}: SourceConnectionFieldsProps) {
  const pull = isPullType(descriptor);
  const pushWithoutConfig = isPushType(descriptor) && hasEmptyConfigSchema(descriptor);
  const accessApi = useApi(accessApiRef);
  const schema = useMemo(
    () => asConfigSchema(descriptor.configSchema),
    [descriptor.configSchema],
  );

  // The "Run from" picker calls the satellite API, which needs satellite read
  // access. Hide it for a source manager who lacks that access; the draft still
  // carries `satelliteId` from the instance, so an existing binding survives a
  // save even when the picker is not shown.
  const { allowed: canReadSatellites } = accessApi.useAccess(
    satelliteAccess.satellite.read,
  );
  const showSatellitePicker = supportsSatellitePicker(descriptor) && canReadSatellites;

  return (
    <div className="space-y-4">
      {pushWithoutConfig ? (
        descriptor.push ? (
          <PushSnippetsPanel
            endpoints={descriptor.push.endpoints}
            signals={descriptor.signals}
            isNew={sourceId === undefined}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            Nothing to configure: this source accepts telemetry as soon as it exists.
          </p>
        )
      ) : (
        <div id={SOURCE_FIELD_IDS.config} tabIndex={-1} className="space-y-2 outline-none">
          <DynamicForm
            schema={schema}
            value={values.config}
            onValueChange={(config) => onChange({ config })}
            onDefaultsFilled={onConfigDefaultsFilled}
            onValidChange={onConfigValidChange}
            keepExistingSecretFields={keepExistingSecretFields}
          />
          {configError && <FormError>{configError}</FormError>}
        </div>
      )}

      {showSatellitePicker && (
        <RunFromSatelliteSelect
          value={values.satelliteId}
          onChange={(satelliteId) => onChange({ satelliteId })}
          disabled={disabled}
        />
      )}

      {pull && (
        <TestConnectionButton
          sourceTypeId={descriptor.id}
          config={values.config}
          sourceId={sourceId}
          disabled={disabled}
        />
      )}
    </div>
  );
}
