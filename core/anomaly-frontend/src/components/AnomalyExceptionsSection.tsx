import { useState } from "react";
import {
  FormError,
  QueryErrorState,
  SectionHeader,
  useEditorForm,
  Panel,
  Spinner,
} from "@checkstack/ui";
import {
  useEditorPartRegistration,
  type AssignmentSettingsSectionContext,
} from "@checkstack/healthcheck-common";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  AnomalyApi,
  PartialAnomalySettingsSchema,
  type AnomalySettings,
  type PartialAnomalySettings,
} from "@checkstack/anomaly-common";
import { useAnomalyFields } from "./useAnomalyFields";
import { checkAnomalySettings } from "./settingsValidation.logic";
import { withTemplateDefaults } from "./fieldOverrideRow.logic";
import {
  anomalyExceptionsPartId,
  exceptionsFormValues,
  exceptionsToStore,
  loadedExceptionSettings,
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

interface LoadedSettings {
  assignment: PartialAnomalySettings | null | undefined;
  template: AnomalySettings | null | undefined;
}

function toForm(loaded: LoadedSettings): AnomalySettingsFormValues {
  return exceptionsFormValues(loaded);
}

/**
 * "Anomaly exceptions" in the health check editor's per-system sheet: this
 * system's overrides of the check's anomaly defaults. Saved with the page's
 * Save (registered as an editor part while it holds changes).
 */
export function AnomalyExceptionsSection({
  configurationId,
  systemId,
  readOnly,
  registerPart,
}: AssignmentSettingsSectionContext) {
  const anomalyClient = usePluginClient(AnomalyApi);

  const assignmentQuery = anomalyClient.getAnomalyAssignmentConfig.useGatedQuery(
    { systemId, configurationId },
    { gcTime: 0, keepOnError: true },
  );
  const templateQuery = anomalyClient.getAnomalyConfig.useGatedQuery({
    configurationId,
  });
  // Both endpoints answer `null` when nothing is stored (no exceptions for
  // this system, no check defaults): that is a loaded state, not "still
  // loading", or the form would never seed and show the platform defaults.
  const loaded: LoadedSettings | undefined = loadedExceptionSettings({
    assignment: assignmentQuery,
    template: templateQuery,
  });

  const editor = useEditorForm({
    data: loaded,
    // Seeded once per (system, check); a refetch never wipes edits.
    key: () => `${systemId}:${configurationId}`,
    toForm,
    initial: DEFAULT_VALUES,
  });

  // A per-system row starts from the check's default override, then the
  // collector default.
  const availableFields = withTemplateDefaults({
    fields: useAnomalyFields({ configurationId }),
    templateOverrides: loaded?.template?.fieldOverrides,
  });

  const updateMutation = anomalyClient.updateAnomalyAssignmentConfig.useMutation();

  // After the first save attempt, problems follow the edits live.
  const [submitted, setSubmitted] = useState(false);
  const check = checkAnomalySettings({
    schema: PartialAnomalySettingsSchema,
    values: editor.form,
  });
  const problems = submitted && !check.ok ? check : undefined;

  useEditorPartRegistration({
    registerPart,
    id: anomalyExceptionsPartId({ systemId }),
    label: "Anomaly exceptions",
    dirty: editor.dirty && !readOnly,
    save: async ({ configurationId: savedId }) => {
      await saveAnomalySettingsPart({
        check,
        onInvalid: () => setSubmitted(true),
        persist: async (config) => {
          await updateMutation.mutateAsync({
            systemId,
            configurationId: savedId,
            config: exceptionsToStore({ values: config, template: loaded?.template }),
          });
          editor.markSaved();
        },
      });
    },
  });

  const failedQuery =
    assignmentQuery.state === "error"
      ? assignmentQuery
      : templateQuery.state === "error"
        ? templateQuery
        : undefined;

  // A caller who may not read the stored settings gets no section at all.
  if (assignmentQuery.state === "denied" || templateQuery.state === "denied") {
    return <></>;
  }

  return (
    <Panel
      as="section"
      padding="lg"
      aria-label="Anomaly exceptions"
      className="space-y-4"
    >
      <SectionHeader
        className="mb-0"
        title="Anomaly exceptions"
        description="Override the check's anomaly defaults for this system only. A value equal to the check's default follows the check."
      />
      {failedQuery?.state === "error" ? (
        <QueryErrorState
          error={failedQuery.error}
          resource="anomaly exceptions"
          onRetry={() => void failedQuery.refetch()}
        />
      ) : loaded === undefined ? (
        <Spinner label="Loading anomaly exceptions..." />
      ) : (
        <AnomalySettingsForm
          values={editor.form}
          onChange={(key, value) =>
            editor.patch({ [key]: value } as Partial<AnomalySettingsFormValues>)
          }
          availableFields={availableFields}
          isLocked={readOnly}
          variant="assignment"
          fieldErrors={problems?.fieldErrors}
        />
      )}
      <FormError>{problems?.formError}</FormError>
    </Panel>
  );
}
