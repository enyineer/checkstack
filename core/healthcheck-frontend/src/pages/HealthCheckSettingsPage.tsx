import { SettingsForm, SettingsPageLayout, SettingsSection } from "@checkstack/ui";
import { usePluginClient, useSettingsSectionShown } from "@checkstack/frontend-api";
import { notificationDefaultsSettings } from "@checkstack/healthcheck-common";
import { HealthCheckApi } from "../api";

/**
 * Settings > Platform > Health checks: the platform-wide defaults every
 * assignment inherits unless it overrides them. The settings shell gates each
 * section from `healthCheckSettingsPage`.
 */
export function HealthCheckSettingsPage() {
  const showNotificationDefaults = useSettingsSectionShown("notification-defaults");
  return (
    <SettingsPageLayout title="Health checks">
      {showNotificationDefaults && <NotificationDefaultsSection />}
    </SettingsPageLayout>
  );
}

function NotificationDefaultsSection() {
  const client = usePluginClient(HealthCheckApi);
  // gcTime: 0 so a warm cache cannot race the one-shot seed in the form.
  const { data: fetched } = client.getPlatformNotificationDefaults.useQuery(
    undefined,
    { gcTime: 0 },
  );
  const save = client.setPlatformNotificationDefaults.useGatedMutation({
    toast: {
      ok: "Notification defaults saved",
      fail: "Failed to save notification defaults",
    },
  });
  return (
    <SettingsSection
      id="notification-defaults"
      title="Notification defaults"
      description="Applies to every health check assignment set to use the platform defaults. Assignments with their own settings are unaffected."
    >
      {save.allowed && (
        <SettingsForm
          settings={notificationDefaultsSettings}
          value={fetched}
          onSave={(value) => save.mutate(value)}
          saving={save.isPending}
          saveLabel="Save defaults"
        />
      )}
    </SettingsSection>
  );
}
