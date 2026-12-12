import React from "react";
import {
  SettingsForm,
  SettingsPageLayout,
  SettingsSection,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  OutboundProxyApi,
  outboundProxySettings,
} from "@checkstack/outbound-proxy-common";

/**
 * Settings > Platform > Outbound proxy: the proxy for calls to the public
 * internet (update checks and usage reports).
 */
export function OutboundProxySettingsPage(): React.ReactElement {
  const client = usePluginClient(OutboundProxyApi);
  const settings = client.getOutboundProxySettings.useGatedQuery();
  const save = client.updateOutboundProxySettings.useMutation({
    toast: {
      ok: "Proxy settings saved",
      fail: "Could not save the proxy settings",
    },
  });
  const value = readyData(settings);

  return (
    <SettingsPageLayout
      title="Outbound proxy"
      description="The proxy for calls this instance makes to the public internet: update checks and usage reports."
    >
      <SettingsSection
        id="proxy"
        title="Proxy"
        description="Applies to calls this instance makes to the public internet: update checks and usage reports."
      >
        <div className="space-y-4" id="field-proxy">
          <p className="text-sm text-muted-foreground">
            This proxy applies to the update check and to usage reports. It does
            not affect calls to internal services. The standard HTTPS_PROXY and
            NO_PROXY environment variables also work and are used when no proxy
            is set here.
          </p>
          <SettingsForm
            settings={outboundProxySettings}
            value={value}
            onSave={(next) => save.mutateAsync(next)}
            saving={save.isPending}
            saveLabel="Save proxy settings"
          />
        </div>
      </SettingsSection>
    </SettingsPageLayout>
  );
}
