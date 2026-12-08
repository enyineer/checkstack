import React, { useState } from "react";
import {
  Button,
  DynamicForm,
  LoadingSpinner,
  SettingsSection,
  toastError,
  useInitOnceForKey,
  useToast,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";

/**
 * Settings > Organization > Sign-in > Registration: whether new people may
 * create an account themselves. Gated on `auth.registration`.
 */
export function RegistrationSection(): React.ReactElement {
  const authClient = usePluginClient(AuthApi);
  const toast = useToast();
  const [settings, setSettings] = useState<{ allowRegistration: boolean }>({
    allowRegistration: true,
  });
  const [valid, setValid] = useState(true);

  const { data: schema, isLoading: schemaLoading } =
    authClient.getRegistrationSchema.useQuery({});
  const { data: status, isLoading: statusLoading } =
    authClient.getRegistrationStatus.useQuery({});

  // Seed the editable form once per load: a background refetch of the same
  // (singleton) settings must not overwrite in-progress edits.
  useInitOnceForKey(status, status ? "registration-loaded" : null, setSettings);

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
      {schemaLoading || statusLoading ? (
        <div className="flex justify-center py-4">
          <LoadingSpinner />
        </div>
      ) : schema ? (
        <div className="space-y-4" id="field-allow-registration">
          <DynamicForm
            schema={schema as Record<string, unknown>}
            value={settings}
            onChange={(value) =>
              setSettings(value as { allowRegistration: boolean })
            }
            onValidChange={setValid}
          />
          <Button
            variant="outline"
            onClick={() => saveMutation.mutate(settings)}
            disabled={saveMutation.isPending || !valid}
          >
            {saveMutation.isPending ? "Saving..." : "Save registration"}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Could not load the registration settings.
        </p>
      )}
    </SettingsSection>
  );
}
