import { useMemo } from "react";
import { useApi, accessApiRef } from "@checkstack/frontend-api";
import {
  DurationInput,
  DynamicForm,
  FormError,
  FormRow,
  Input,
  Textarea,
} from "@checkstack/ui";
import { satelliteAccess } from "@checkstack/satellite-common";
import {
  MAX_SOURCE_NAME_CHARS,
  MAX_SOURCE_DESCRIPTION_CHARS,
  type SourceTypeDescriptor,
} from "@checkstack/telemetry-common";
import {
  asConfigSchema,
  hasEmptyConfigSchema,
  isPullType,
  isPushType,
  supportsSatellitePicker,
  type SourceEditorErrors,
  type SourceEditorValues,
} from "../lib/source-form.logic";
import { TestConnectionButton } from "./TestConnectionButton";
import { RunFromSatelliteSelect } from "./RunFromSatelliteSelect";
import { PushSnippetsPanel } from "./PushSnippetsPanel";

export interface SourceConfigFieldsProps {
  descriptor: SourceTypeDescriptor;
  values: SourceEditorValues;
  onChange: (patch: Partial<SourceEditorValues>) => void;
  /** Secret keys with stored values (EDIT mode) for keep-existing semantics. */
  keepExistingSecretFields?: string[];
  /** Existing source id, so "Test connection" can reuse stored secrets. */
  sourceId?: string;
  disabled?: boolean;
  /** Inline problems shown after a save attempt (see `validateSourceEditor`). */
  errors?: SourceEditorErrors;
  /** The config form's validity, for the save check. */
  onConfigValidChange?: (valid: boolean) => void;
}

/**
 * The name/description/config/interval fields shared by the create and edit
 * dialogs. The config section is rendered from the type's serialized
 * `configSchema` with its field hints (labels, durations, enums, and
 * caller-scoped `field.resource` pickers); a field that needs its own control
 * contributes a renderer through `FieldRendererSlot`.
 */
export function SourceConfigFields({
  descriptor,
  values,
  onChange,
  keepExistingSecretFields,
  sourceId,
  disabled,
  errors = {},
  onConfigValidChange,
}: SourceConfigFieldsProps) {
  const pull = isPullType(descriptor);
  // A push-mode type with an empty config schema has nothing to configure - the
  // platform Sources section is its only ingest surface. Skip the empty form and
  // (when it declares endpoints) show its setup snippets in place instead.
  const pushWithoutConfig =
    isPushType(descriptor) && hasEmptyConfigSchema(descriptor);
  const accessApi = useApi(accessApiRef);

  // The "Run from" picker calls the satellite API, which needs satellite read
  // access. Hide it for a source manager who lacks that access; the form still
  // seeds `satelliteId` from the instance, so an existing binding is preserved
  // on save even when the picker is not shown (mirrors ScrapeTargetDialog).
  const { allowed: canReadSatellites } = accessApi.useAccess(
    satelliteAccess.satellite.read,
  );
  const showSatellitePicker =
    supportsSatellitePicker(descriptor) && canReadSatellites;

  return (
    <div className="space-y-4">
      <FormRow label="Name" htmlFor="source-name" required error={errors.name}>
        <Input
          id="source-name"
          value={values.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder="prod-us-east"
          autoFocus
          maxLength={MAX_SOURCE_NAME_CHARS}
          disabled={disabled}
          invalid={errors.name !== undefined}
        />
      </FormRow>

      <FormRow label="Description" htmlFor="source-description">
        <Textarea
          id="source-description"
          value={values.description}
          onChange={(e) => onChange({ description: e.target.value })}
          placeholder="What this source ingests and where it comes from"
          rows={2}
          maxLength={MAX_SOURCE_DESCRIPTION_CHARS}
          disabled={disabled}
        />
      </FormRow>

      {pushWithoutConfig ? (
        descriptor.push && (
          <PushSnippetsPanel
            endpoints={descriptor.push.endpoints}
            signals={descriptor.signals}
          />
        )
      ) : (
        <div className="space-y-2">
          <ConfigSection
            descriptor={descriptor}
            config={values.config}
            onConfigChange={(config) => onChange({ config })}
            keepExistingSecretFields={keepExistingSecretFields}
            onValidChange={onConfigValidChange}
          />
          {errors.config && <FormError>{errors.config}</FormError>}
        </div>
      )}

      {pull && descriptor.pull && (
        <FormRow
          label="Poll interval"
          htmlFor="source-interval"
          hint={`Minimum ${descriptor.pull.minIntervalSeconds} seconds. Leave empty to use the default of ${descriptor.pull.defaultIntervalSeconds} seconds.`}
          error={errors.intervalSeconds}
        >
          <DurationInput
            id="source-interval"
            storedAs="s"
            presets={intervalPresets(descriptor.pull.minIntervalSeconds)}
            min={`${descriptor.pull.minIntervalSeconds}s`}
            value={values.intervalSeconds ?? undefined}
            onChange={(next) => onChange({ intervalSeconds: next ?? null })}
            disabled={disabled}
            invalid={errors.intervalSeconds !== undefined}
          />
        </FormRow>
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

/** Quick picks of a poll interval that respect the type's minimum. */
function intervalPresets(minSeconds: number): string[] {
  const candidates: Array<[number, string]> = [
    [30, "30s"],
    [60, "1m"],
    [300, "5m"],
    [900, "15m"],
    [3600, "1h"],
  ];
  return candidates.filter(([seconds]) => seconds >= minSeconds).map(([, literal]) => literal);
}

/**
 * Config editor: the type's config schema rendered with its field hints. Inline
 * errors show as you edit; the dialog blocks the save while it is invalid.
 */
function ConfigSection({
  descriptor,
  config,
  onConfigChange,
  keepExistingSecretFields,
  onValidChange,
}: {
  descriptor: SourceTypeDescriptor;
  config: Record<string, unknown>;
  onConfigChange: (config: Record<string, unknown>) => void;
  keepExistingSecretFields?: string[];
  onValidChange?: (valid: boolean) => void;
}) {
  const schema = useMemo(
    () => asConfigSchema(descriptor.configSchema),
    [descriptor.configSchema],
  );

  return (
    <DynamicForm
      schema={schema}
      value={config}
      onChange={onConfigChange}
      onValidChange={onValidChange}
      keepExistingSecretFields={keepExistingSecretFields}
      showInlineErrors
    />
  );
}
