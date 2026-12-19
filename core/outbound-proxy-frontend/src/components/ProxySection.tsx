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
      description="Applies to every outbound download and call to the public internet: downloads, update checks and usage reports."
    >
      <div className="space-y-4" id="field-proxy">
        <p className="text-sm text-muted-foreground">
          It does not affect calls to internal services. The standard
          HTTPS_PROXY and NO_PROXY environment variables also work and are used
          when no proxy is set here. Software that bypasses the platform (for
          example a package installer you run yourself) needs its own proxy
          settings.
        </p>
        <SettingsForm
          settings={outboundProxySettings}
          value={value}
          onSave={(next) =>
            onSave({ proxyUrl: next.proxyUrl, noProxy: next.noProxy })
          }
          saving={saving}
          saveLabel="Save proxy settings"
          idPrefix="proxy-"
        />
      </div>
    </SettingsSection>
  );
}
