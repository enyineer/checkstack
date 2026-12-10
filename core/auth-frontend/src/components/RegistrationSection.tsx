import React from "react";
import {
  SettingsForm,
  SettingsSection,
  toastError,
  useToast,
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
  const toast = useToast();
  // gcTime: 0 so a warm cache cannot race the one-shot seed in the form.
  const { data: settings } = authClient.getRegistrationSettings.useQuery(
    {},
    { gcTime: 0 },
  );
  const saveMutation = authClient.setRegistrationStatus.useMutation({
    onSuccess: () => toast.success("Registration settings saved"),
    onError: (error) => toastError(toast, "Could not save registration", error),
  });

  return (
    <SettingsSection
      id="registration"
      title="Registration"
      description="Whether new people may create an account themselves."
    >
      <SettingsForm
        id="field-allow-registration"
        settings={registrationSettings}
        value={settings}
        onSave={(value) => saveMutation.mutate(value)}
        saving={saveMutation.isPending}
        saveLabel="Save registration"
        variant="outline"
      />
    </SettingsSection>
  );
}
