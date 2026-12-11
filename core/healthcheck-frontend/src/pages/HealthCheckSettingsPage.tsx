import React from "react";
import { SettingsPageLayout, SettingsSection, Toggle } from "@checkstack/ui";
import { usePluginClient, useSettingsSectionShown } from "@checkstack/frontend-api";
import {
  DEFAULT_NOTIFICATION_POLICY,
  NotificationPolicySchema,
  builtInHealthCheckDefaults,
} from "@checkstack/healthcheck-common";
import { HealthCheckApi } from "../api";

/**
 * Settings > Platform > Health checks: the defaults every check uses unless
 * it sets its own. The settings shell gates each section from
 * `healthCheckSettingsPage`; the built-in defaults are shown read-only next to
 * the notification defaults (same audience), because the editor refers to them.
 */
export function HealthCheckSettingsPage() {
  const showNotificationDefaults = useSettingsSectionShown("notification-defaults");
  return (
    <SettingsPageLayout title="Health checks">
      {showNotificationDefaults && <NotificationDefaultsSection />}
      {showNotificationDefaults && <BuiltInDefaultsSection />}
    </SettingsPageLayout>
  );
}

function NotificationDefaultsSection() {
  const client = usePluginClient(HealthCheckApi);
  const { data: fetched } = client.getPlatformNotificationDefaults.useGatedQuery(undefined);
  const save = client.setPlatformNotificationDefaults.useGatedMutation({
    toast: {
      ok: "Notification default saved",
      fail: "Failed to save the notification default",
    },
  });
  // One switch saves on change (final UX critique L13): a whole Save button
  // for a single setting was a second step for nothing. Optimistic until the
  // server answers; a failed save falls back to the stored value.
  const [pending, setPending] = React.useState<boolean>();
  const stored = fetched?.suppressDeEscalations ?? DEFAULT_NOTIFICATION_POLICY.suppressDeEscalations;
  const checked = pending ?? stored;
  // Label and help come from the one schema the form, the per-system
  // override and the AI tools share.
  const meta = NotificationPolicySchema.shape.suppressDeEscalations.unwrap().meta();
  const label = typeof meta?.title === "string" ? meta.title : "Do not notify when a system gets better but is not yet healthy";
  const description = typeof meta?.description === "string" ? meta.description : undefined;
  return (
    <SettingsSection
      id="notification-defaults"
      title="Notification defaults"
      description="Every check uses these unless it sets its own. A check or system with its own settings is unaffected."
    >
      <div className="flex items-start justify-between gap-4 px-4 py-3">
        <div className="space-y-0.5">
          <p id="hc-suppress-label" className="text-sm font-medium text-foreground">
            {label}
          </p>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        <Toggle
          aria-labelledby="hc-suppress-label"
          checked={checked}
          disabled={!save.allowed || fetched === undefined || save.isPending}
          onCheckedChange={(next) => {
            setPending(next);
            save.mutate(
              { ...fetched, suppressDeEscalations: next },
              { onSettled: () => setPending(undefined) },
            );
          }}
        />
      </div>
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
          <div key={line.id} className="grid gap-1 px-4 py-3 sm:grid-cols-[12rem_1fr]">
            <dt className="text-sm font-medium text-foreground">{line.label}</dt>
            <dd className="space-y-0.5">
              <p className="text-sm text-foreground">{line.value}</p>
              <p className="text-xs text-muted-foreground">{line.whereToChange}</p>
            </dd>
          </div>
        ))}
      </dl>
    </SettingsSection>
  );
}
