import {
  QueryBoundary,
  SettingsForm,
  SettingsPageLayout,
  SettingsSection,
} from "@checkstack/ui";
import {
  usePluginClient,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import {
  AutomationApi,
  runRetentionSettings,
} from "@checkstack/automation-common";

/**
 * Settings > Organization > Automations: instance-wide automation settings.
 * The settings shell gates each section from `automationSettingsPage`.
 */
export const AutomationSettingsPage = () => {
  const showRetention = useSettingsSectionShown("retention");
  return (
    <SettingsPageLayout title="Automations">
      {showRetention && <RunRetentionSection />}
    </SettingsPageLayout>
  );
};

function RunRetentionSection() {
  const client = usePluginClient(AutomationApi);
  // gcTime: 0 so a warm cache cannot race the one-shot seed in the form.
  const fetched = client.getRunRetentionSettings.useGatedQuery(
    {},
    { gcTime: 0 },
  );
  const save = client.setRunRetentionSettings.useGatedMutation({
    toast: { ok: "Run retention saved", fail: "Failed to save run retention" },
  });

  return (
    <SettingsSection
      id="retention"
      title="Run retention"
      description="How long finished runs, their steps and their artifacts are kept. Waiting and running runs are never deleted, and the newest artifact per context key is kept so later runs for the same entity can still read it."
    >
      {/* The shell shows this section only to callers of the same
          procedure, so `allowed` is the normal case; it still guards the
          form if the verdict changes under an open page. */}
      {/* A failed read shows the error, never a defaults-seeded form that
          would overwrite the stored values on save. */}
      {save.allowed && (
        <QueryBoundary query={fetched} resource="run retention settings">
          {(value) => (
            <SettingsForm
              settings={runRetentionSettings}
              value={value}
              onSave={(next) => save.mutate(next)}
              saving={save.isPending}
              saveLabel="Save run retention"
            />
          )}
        </QueryBoundary>
      )}
    </SettingsSection>
  );
}
