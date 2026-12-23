import React from "react";
import { SettingsForm, SettingsSection } from "@checkstack/ui";
import {
  outboundProxySettings,
  type OutboundProxySettings,
} from "@checkstack/outbound-proxy-common";

/**
 * The proxy for every outbound download and call to the public internet. The
 * form edits the proxy fields only; the other fields of the settings have
 * their own sections, so saving here sends just these two.
 */
export function ProxySection({
  value,
  saving,
  onSave,
}: {
  value: Partial<OutboundProxySettings> | undefined;
  saving: boolean;
  onSave: (
    patch: Pick<OutboundProxySettings, "proxyUrl" | "noProxy">,
  ) => Promise<unknown>;
}): React.ReactElement {
  return (
    <SettingsSection
      id="proxy"
      title="Proxy"
      description="Sent through this proxy: downloads, update checks, usage reports and every other call to the public internet. Calls to internal services are not affected."
    >
      <div className="space-y-4" id="field-proxy">
        <p className="text-sm text-muted-foreground">
          If you leave this empty, the standard HTTPS_PROXY and NO_PROXY
          environment variables are used. Software you run yourself, such as a
          package installer, needs its own proxy settings.
        </p>
        <SettingsForm
          settings={outboundProxySettings}
          value={value}
          onSave={(next) =>
            onSave({ proxyUrl: next.proxyUrl, noProxy: next.noProxy })
          }
          pending={saving}
          saveLabel="Save proxy settings"
          idPrefix="proxy-"
        />
      </div>
    </SettingsSection>
  );
}
