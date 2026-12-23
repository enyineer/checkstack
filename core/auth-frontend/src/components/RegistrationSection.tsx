import { CHANGES_SAVED } from "@checkstack/common";
import React from "react";
import {
  LoadingSpinner,
  QueryBoundary,
  SettingsForm,
  SettingsSection,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, registrationSettings } from "@checkstack/auth-common";

/**
 * Settings > Organization > Sign-in > Registration: whether new people may
 * create an account themselves. A plain form rendered from the
 * `registrationSettings` schema; gated on `auth.registration`.
 */
export function RegistrationSection(): React.ReactElement {
  const authClient = usePluginClient(AuthApi);
  // gcTime: 0 so a warm cache cannot race the one-shot seed in the form.
  const settingsRead = authClient.getRegistrationSettings.useGatedQuery(
    {},
    { gcTime: 0 },
  );
  const saveMutation = authClient.setRegistrationStatus.useMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the registration settings" },
  });

  return (
    <SettingsSection
      id="registration"
      title="Registration"
      description="Whether new people may create an account themselves."
    >
      {/* The form seeds from the saved value: a failed read must not offer
          to save the default over it. */}
      <QueryBoundary
        query={settingsRead}
        resource="the registration settings"
        loading={
          <div className="flex justify-center py-4">
            <LoadingSpinner />
          </div>
        }
      >
        {(settings) => (
          <SettingsForm
            id="field-allow-registration"
            settings={registrationSettings}
            value={settings}
            onSave={(value) => saveMutation.mutate(value)}
            pending={saveMutation.isPending}
            saveLabel="Save registration"
          />
        )}
      </QueryBoundary>
    </SettingsSection>
  );
}
