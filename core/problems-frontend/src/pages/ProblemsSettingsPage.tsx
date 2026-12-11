import { SettingsForm, SettingsPageLayout, SettingsSection } from "@checkstack/ui";
import { readyData, usePluginClient, useSettingsSectionShown } from "@checkstack/frontend-api";
import { ProblemsApi, problemRetentionSettings } from "@checkstack/problems-common";

/**
 * Settings > Platform > Problems: how long closed problems are kept. The
 * settings shell gates each section from `problemsSettingsPage`.
 */
export function ProblemsSettingsPage() {
  const showRetention = useSettingsSectionShown("retention");
  return (
    <SettingsPageLayout title="Problems">{showRetention && <RetentionSection />}</SettingsPageLayout>
  );
}

function RetentionSection() {
  const client = usePluginClient(ProblemsApi);
  // gcTime: 0 so a warm cache cannot race the one-shot seed in the form.
  // `readyData`: the form's prefill only (it falls back to the schema defaults).
  const fetched = readyData(client.getRetentionSettings.useGatedQuery({}, { gcTime: 0 }));
  const save = client.setRetentionSettings.useGatedMutation({
    toast: { ok: "Problem retention saved", fail: "Failed to save problem retention" },
  });
  return (
    <SettingsSection
      id="retention"
      title="Retention"
      description="How many days a closed problem, its timeline and its links are kept. Open, recovering and flapping problems are never deleted."
    >
      {save.allowed && (
        <SettingsForm
          settings={problemRetentionSettings}
          value={fetched}
          onSave={(value) => save.mutate(value)}
          saving={save.isPending}
          saveLabel="Save retention"
        />
      )}
    </SettingsSection>
  );
}
