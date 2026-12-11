import { useState } from "react";
import { FormError, SectionHeader, useEditorForm } from "@checkstack/ui";
import { Activity } from "lucide-react";
import {
  useEditorPartRegistration,
  type HealthCheckEditorSectionContext,
} from "@checkstack/healthcheck-frontend";
import { usePluginClient } from "@checkstack/frontend-api";
import { AnomalyApi, AnomalySettingsSchema } from "@checkstack/anomaly-common";
import { useAnomalyFields } from "./useAnomalyFields";
import { checkAnomalySettings } from "./settingsValidation.logic";
import {
  ANOMALY_DEFAULTS_PART_ID,
  saveAnomalySettingsPart,
} from "./anomalyEditorPart.logic";
import {
  AnomalySettingsForm,
  type AnomalySettingsFormValues,
} from "./AnomalySettingsForm";

const DEFAULT_VALUES: AnomalySettingsFormValues = {
  enabled: true,
  baselineWindow: "7d",
  notify: true,
  fieldOverrides: {},
};

/**
 * "Anomaly defaults" in the health check editor's "More" area: the check's
 * anomaly detection defaults for every system. Saved with the page's Save
 * (registered as an editor part while it holds changes).
 */
export function AnomalyDefaultsSection({
  configurationId,
  strategyId,
  readOnly,
  registerPart,
}: HealthCheckEditorSectionContext) {
  const anomalyClient = usePluginClient(AnomalyApi);

  const editor = useEditorForm({
    useLoader: (options) =>
      anomalyClient.getAnomalyConfig.useQuery(
        { configurationId: configurationId ?? "" },
        { ...options, enabled: !!configurationId },
      ),
    // Seeded once per check; background refetches never wipe edits.
    key: () => configurationId,
    toForm: (record): AnomalySettingsFormValues => ({
      enabled: record?.data?.enabled ?? true,
      baselineWindow: record?.data?.baselineWindow ?? "7d",
      notify: record?.data?.notify ?? true,
      fieldOverrides: record?.data?.fieldOverrides ?? {},
    }),
    initial: DEFAULT_VALUES,
  });

  const availableFields = useAnomalyFields({ configurationId, strategyId });
  const updateMutation = anomalyClient.updateAnomalyConfig.useMutation();

  // After the first save attempt, problems follow the edits live.
  const [submitted, setSubmitted] = useState(false);
  const check = checkAnomalySettings({
    schema: AnomalySettingsSchema,
    values: editor.form,
  });
  const problems = submitted && !check.ok ? check : undefined;

  useEditorPartRegistration({
    registerPart,
    id: ANOMALY_DEFAULTS_PART_ID,
    label: "Anomaly defaults",
    dirty: editor.dirty && !readOnly,
    save: async ({ configurationId: savedId }) => {
      await saveAnomalySettingsPart({
        check,
        onInvalid: () => setSubmitted(true),
        persist: async (config) => {
          await updateMutation.mutateAsync({ configurationId: savedId, config });
          editor.markSaved();
        },
      });
    },
  });

  return (
    <section
      aria-label="Anomaly defaults"
      className="space-y-4 rounded-lg border bg-card p-4"
    >
      <SectionHeader
        className="mb-0"
        icon={<Activity className="h-5 w-5" />}
        title="Anomaly defaults"
        description="How anomaly detection learns this check's normal behavior. Applies to every system unless a system has its own exceptions."
      />
      {editor.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading anomaly settings...</p>
      ) : (
        <AnomalySettingsForm
          values={editor.form}
          onChange={(key, value) =>
            editor.patch({ [key]: value } as Partial<AnomalySettingsFormValues>)
          }
          availableFields={availableFields}
          isLocked={readOnly}
          variant="template"
          fieldErrors={problems?.fieldErrors}
        />
      )}
      <FormError>{problems?.formError}</FormError>
    </section>
  );
}
