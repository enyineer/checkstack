import {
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
 * Settings > Platform > Health checks: the defaults every check uses unless
 * it sets its own. The settings shell gates each section from
 * `healthCheckSettingsPage`; the built-in defaults are shown read-only next to
 * the notification defaults (same audience), because the editor refers to them.
 */
export function HealthCheckSettingsPage() {
  const showNotificationDefaults = useSettingsSectionShown(
    "notification-defaults",
  );
  return (
    <SettingsPageLayout title="Health checks">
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
      ok: "Notification default saved",
      fail: "Failed to save the notification default",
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
          saving={save.isPending}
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
      <dl className="divide-y divide-border">
        {builtInHealthCheckDefaults().map((line) => (
          <div
            key={line.id}
            className="grid gap-1 px-4 py-3 sm:grid-cols-[12rem_1fr]"
          >
            <dt className="text-sm font-medium text-foreground">
              {line.label}
            </dt>
            <dd className="space-y-0.5">
              <p className="text-sm text-foreground">{line.value}</p>
              <p className="text-xs text-muted-foreground">
                {line.whereToChange}
              </p>
            </dd>
          </div>
        ))}
      </dl>
    </SettingsSection>
  );
}
