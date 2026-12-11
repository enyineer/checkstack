import { useState, useEffect } from "react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  Button,
  FormError,
} from "@checkstack/ui";
import { Activity, Save } from "lucide-react";
import type { AssignmentIDEContext } from "@checkstack/healthcheck-frontend";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  AnomalyApi,
  PartialAnomalySettingsSchema,
} from "@checkstack/anomaly-common";
import { useAnomalyFields } from "./useAnomalyFields";
import { checkAnomalySettings } from "./settingsValidation.logic";
import { withTemplateDefaults } from "./fieldOverrideRow.logic";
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

export function AnomalyConfigPanel({ context }: { context: AssignmentIDEContext }) {
  const anomalyClient = usePluginClient(AnomalyApi);

  const [values, setValues] = useState<AnomalySettingsFormValues>(DEFAULT_VALUES);

  const { data: configRecord, isLoading: isLoadingConfig } =
    anomalyClient.getAnomalyAssignmentConfig.useQuery(
      { systemId: context.systemId, configurationId: context.configurationId },
      { enabled: !!context.systemId && !!context.configurationId },
    );

  const { data: templateRecord, isLoading: isLoadingTemplate } =
    anomalyClient.getAnomalyConfig.useQuery(
      { configurationId: context.configurationId },
      { enabled: !!context.configurationId },
    );

  const baseAvailableFields = useAnomalyFields(context.configurationId);

  // A per-system row starts from the check's template override, then the
  // collector default.
  const availableFields = withTemplateDefaults({
    fields: baseAvailableFields,
    templateOverrides: templateRecord?.data?.fieldOverrides,
  });

  useEffect(() => {
    if (configRecord?.data) {
      const tpl = templateRecord?.data;
      setValues({
        enabled: configRecord.data.enabled ?? true,
        baselineWindow:
          configRecord.data.baselineWindow ?? tpl?.baselineWindow ?? "7d",
        notify: configRecord.data.notify ?? tpl?.notify ?? true,
        fieldOverrides: configRecord.data.fieldOverrides ?? {},
      });
    }
  }, [configRecord, templateRecord]);

  const updateMutation = anomalyClient.updateAnomalyAssignmentConfig.useMutation({
    toast: {
      ok: "Assignment exceptions saved",
      fail: "Failed to save assignment exceptions",
    },
  });

  const handleChange = <K extends keyof AnomalySettingsFormValues>(
    key: K,
    value: AnomalySettingsFormValues[K],
  ) => {
    setValues((prev) => ({ ...prev, [key]: value }));
  };

  // After the first save attempt, problems follow the edits live.
  const [submitted, setSubmitted] = useState(false);
  const check = checkAnomalySettings({ schema: PartialAnomalySettingsSchema, values });
  const problems = submitted && !check.ok ? check : undefined;

  const handleSave = () => {
    setSubmitted(true);
    if (!check.ok) return;
    updateMutation.mutate({
      systemId: context.systemId,
      configurationId: context.configurationId,
      config: check.value,
    });
  };

  if (isLoadingConfig || isLoadingTemplate) {
    return <div className="p-6 text-muted-foreground">Loading anomaly exceptions...</div>;
  }

  return (
    <Card className="flex flex-col h-full border-0 rounded-none shadow-none">
      <CardHeader className="pb-4">
        <div className="flex items-center gap-2">
          <Activity className="h-5 w-5 text-primary" />
          <div>
            <CardTitle className="text-lg">Assignment exceptions</CardTitle>
            <CardDescription>
              Override the anomaly detection defaults for this specific system assignment.
            </CardDescription>
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex-1 space-y-6 overflow-y-auto">
        <AnomalySettingsForm
          values={values}
          onChange={handleChange}
          availableFields={availableFields}
          isLocked={context.isLocked}
          variant="assignment"
          fieldErrors={problems?.fieldErrors}
        />
      </CardContent>

      <CardFooter className="flex flex-col items-stretch gap-3 border-t pt-4">
        <FormError>{problems?.formError}</FormError>
        <div className="flex justify-end">
          <Button
            onClick={handleSave}
            disabled={updateMutation.isPending || context.isLocked}
          >
            {updateMutation.isPending ? "Saving..." : (
              <>
                <Save className="mr-2 h-4 w-4" />
                Save Exceptions
              </>
            )}
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}
