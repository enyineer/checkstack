import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  Button,
  useEditorForm,
  FormError,
} from "@checkstack/ui";
import { useState } from "react";
import { Activity, Save } from "lucide-react";
import type { HealthCheckConfigIDEContext } from "@checkstack/healthcheck-frontend";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  AnomalyApi,
  AnomalySettingsSchema,
} from "@checkstack/anomaly-common";
import { useAnomalyFields } from "./useAnomalyFields";
import { checkAnomalySettings } from "./settingsValidation.logic";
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

export function AnomalyTemplatePanel({ context }: { context: HealthCheckConfigIDEContext }) {
  const anomalyClient = usePluginClient(AnomalyApi);

  const editor = useEditorForm({
    useLoader: (options) =>
      anomalyClient.getAnomalyConfig.useQuery(
        { configurationId: context.configurationId },
        { ...options, enabled: !!context.configurationId },
      ),
    // Seeded once per configuration id; background refetches never wipe edits.
    key: () => context.configurationId,
    toForm: (record): AnomalySettingsFormValues => ({
      enabled: record?.data?.enabled ?? true,
      baselineWindow: record?.data?.baselineWindow ?? "7d",
      notify: record?.data?.notify ?? true,
      fieldOverrides: record?.data?.fieldOverrides ?? {},
    }),
    initial: DEFAULT_VALUES,
  });
  const values = editor.form;
  const isLoading = editor.isLoading;

  const availableFields = useAnomalyFields(context.configurationId);

  const updateMutation = anomalyClient.updateAnomalyConfig.useMutation({
    toast: {
      ok: "Anomaly detection settings saved",
      fail: "Failed to save settings",
    },
  });

  const handleChange = <K extends keyof AnomalySettingsFormValues>(
    key: K,
    value: AnomalySettingsFormValues[K],
  ) => {
    editor.patch({ [key]: value } as Partial<AnomalySettingsFormValues>);
  };

  // After the first save attempt, problems follow the edits live.
  const [submitted, setSubmitted] = useState(false);
  const check = checkAnomalySettings({ schema: AnomalySettingsSchema, values });
  const problems = submitted && !check.ok ? check : undefined;

  const handleSave = () => {
    setSubmitted(true);
    if (!check.ok) return;
    updateMutation.mutate({
      configurationId: context.configurationId,
      config: check.value,
    });
  };

  if (isLoading) {
    return <div className="p-6 text-muted-foreground">Loading anomaly settings...</div>;
  }

  return (
    <Card className="flex flex-col h-full border-0 rounded-none shadow-none">
      <CardHeader className="pb-4">
        <div className="flex items-center gap-2">
          <Activity className="h-5 w-5 text-primary" />
          <div>
            <CardTitle className="text-lg">Template anomaly defaults</CardTitle>
            <CardDescription>
              Configure the default machine learning sensitivity and baseline windows for this health check template. These settings cascade to all assignments unless specifically overridden.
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
          variant="template"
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
              Save Defaults
            </>
          )}
        </Button>
        </div>
      </CardFooter>
    </Card>
  );
}
