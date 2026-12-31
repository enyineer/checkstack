import React from "react";
import { Disclosure, SettingsForm, SettingsSection } from "@checkstack/ui";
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
  value:
    | (Partial<OutboundProxySettings> & { storedSecretFields?: string[] })
    | undefined;
  saving: boolean;
  onSave: (
    patch: Pick<OutboundProxySettings, "proxyUrl" | "noProxy">,
  ) => Promise<unknown>;
}): React.ReactElement {
  return (
    <SettingsSection
      id="proxy"
      title="Proxy"
      description="For everything Checkstack sends to the internet, such as downloads, update checks and usage reports. Calls to internal services are not affected."
    >
      <div className="space-y-4" id="field-proxy">

        <SettingsForm
          settings={outboundProxySettings}
          value={value}
          storedSecretFields={value?.storedSecretFields}
          onSave={(next) =>
            // A field the update leaves out keeps its value: send the empty text.
            onSave({ proxyUrl: next.proxyUrl, noProxy: next.noProxy ?? "" })
          }
          pending={saving}
          idPrefix="proxy-"
        />
        <Disclosure
          label="Set the proxy on the server instead"
          className="text-sm text-muted-foreground"
        >
          <p className="mt-1">
            Without a proxy here, Checkstack uses the environment variables
            HTTPS_PROXY and NO_PROXY of the server.
          </p>
        </Disclosure>
      </div>
    </SettingsSection>
  );
}
