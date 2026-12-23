import { CHANGES_SAVED } from "@checkstack/common";
import {
  FactList,
  SettingsForm,
  SettingsPageLayout,
  SettingsSection,
} from "@checkstack/ui";
import {
  readyData,
  usePluginClient,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import {
  builtInHealthCheckDefaults,
  notificationDefaultsSettings,
} from "@checkstack/healthcheck-common";
import { HealthCheckApi } from "../api";

/**
 * Settings > Platform > Health check settings: the defaults every check uses unless
 * it sets its own. The settings shell gates each section from
 * `healthCheckSettingsPage`; the built-in defaults are shown read-only next to
 * the notification defaults (same audience), because the editor refers to them.
 */
export function HealthCheckSettingsPage() {
  const showNotificationDefaults = useSettingsSectionShown(
    "notification-defaults",
  );
  return (
    <SettingsPageLayout title="Health check settings">
      {showNotificationDefaults && <NotificationDefaultsSection />}
      {showNotificationDefaults && <BuiltInDefaultsSection />}
    </SettingsPageLayout>
  );
}

function NotificationDefaultsSection() {
  const client = usePluginClient(HealthCheckApi);
  // gcTime: 0 so a warm cache cannot race the one-shot seed in the form.
  // `readyData`: the form's prefill only (it falls back to the schema defaults).
  const fetched = readyData(
    client.getPlatformNotificationDefaults.useGatedQuery(undefined, {
      gcTime: 0,
    }),
  );
  const save = client.setPlatformNotificationDefaults.useGatedMutation({
    toast: {
      ok: CHANGES_SAVED,
      fail: "Could not save the notification default",
    },
  });
  return (
    <SettingsSection
      id="notification-defaults"
      title="Notification defaults"
      description="Every check uses these unless it sets its own. A check or system with its own settings is unaffected."
    >
      {save.allowed && (
        // One switch: it saves on change, no separate "Save defaults" step
        // (final UX critique L13). Label and help come from the schema.
        <SettingsForm
          settings={notificationDefaultsSettings}
          value={fetched}
          onSave={(value) => save.mutate(value)}
          pending={save.isPending}
          saveLabel="Save"
          autoSave
        />
      )}
    </SettingsSection>
  );
}

/**
 * The built-in thresholds and run-history retention. They are fixed in
 * Checkstack (not stored settings), so they are listed, not edited, with
 * where a check sets its own.
 */
function BuiltInDefaultsSection() {
  return (
    <SettingsSection
      id="built-in-defaults"
      title="Built-in defaults"
      description="Every check uses these unless it sets its own. They are fixed in Checkstack and cannot be changed here."
    >
      <FactList
        divided
        labelWidth="12rem"
        className="px-4"
        facts={builtInHealthCheckDefaults().map((line) => ({
          key: line.id,
          label: <span className="font-medium text-foreground">{line.label}</span>,
          value: (
            <span className="block space-y-0.5 py-1">
              <span className="block text-foreground">{line.value}</span>
              <span className="block text-xs text-muted-foreground">{line.whereToChange}</span>
            </span>
          ),
        }))}
      />
    </SettingsSection>
  );
}
