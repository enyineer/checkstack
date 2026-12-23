import { CHANGES_SAVED } from "@checkstack/common";
import { SettingsForm, SettingsPageLayout, SettingsSection } from "@checkstack/ui";
import { readyData, usePluginClient, useSettingsSectionShown } from "@checkstack/frontend-api";
import { ProblemsApi, problemRetentionSettings } from "@checkstack/problems-common";

/**
 * Settings > Platform > Problem settings: how long closed problems are kept. The
 * settings shell gates each section from `problemsSettingsPage`.
 */
export function ProblemsSettingsPage() {
  const showRetention = useSettingsSectionShown("retention");
  return (
    <SettingsPageLayout title="Problem settings">{showRetention && <RetentionSection />}</SettingsPageLayout>
  );
}

function RetentionSection() {
  const client = usePluginClient(ProblemsApi);
  // gcTime: 0 so a warm cache cannot race the one-shot seed in the form.
  // `readyData`: the form's prefill only (it falls back to the schema defaults).
  const fetched = readyData(client.getRetentionSettings.useGatedQuery({}, { gcTime: 0 }));
  const save = client.setRetentionSettings.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the problem retention" },
  });
  return (
    <SettingsSection
      id="retention"
      title="Retention"
      description="Open, recovering and flapping problems are never deleted."
    >
      {save.allowed && (
        <SettingsForm
          settings={problemRetentionSettings}
          value={fetched}
          onSave={(value) => save.mutate(value)}
          pending={save.isPending}
          saveLabel="Save retention"
        />
      )}
    </SettingsSection>
  );
}
