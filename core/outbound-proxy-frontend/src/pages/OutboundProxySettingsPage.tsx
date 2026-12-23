import { CHANGES_SAVED } from "@checkstack/common";
import React from "react";
import {
  SettingsPageLayout,
  LoadingSpinner,
  QueryErrorState,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { OutboundProxyApi } from "@checkstack/outbound-proxy-common";
import { useSecretNames } from "@checkstack/secrets-frontend";
import { CertificatesSection } from "../components/CertificatesSection";
import { FallbackSection } from "../components/FallbackSection";
import { MirrorsSection } from "../components/MirrorsSection";
import { OfflineSection } from "../components/OfflineSection";
import { ProxySection } from "../components/ProxySection";
import { TestSection } from "../components/TestSection";

/**
 * Settings > Platform > Outbound network: how this instance reaches the
 * internet. The proxy, the trusted certificates, the mirror rules and the
 * upstream-fallback switch apply to every outbound download and call; a
 * section tests a URL and a host's TLS; and the offline bundle exports what
 * features download.
 */
export function OutboundProxySettingsPage(): React.ReactElement {
  const client = usePluginClient(OutboundProxyApi);
  // `gcTime: 0`: the mirror editor seeds its draft from this read once.
  const settingsRead = client.getOutboundProxySettings.useGatedQuery(
    {},
    { gcTime: 0 },
  );
  const described = readyData(
    client.describeTrustedCertificates.useGatedQuery(),
  );
  const artifacts = readyData(client.listOfflineArtifacts.useGatedQuery());
  const { secretNames } = useSecretNames();
  const save = client.updateOutboundProxySettings.useMutation({
    toast: {
      ok: CHANGES_SAVED,
      fail: "Could not save the settings",
    },
  });
  const inspect = client.inspectCertificates.useMutation();
  const testDownload = client.testDownload.useMutation({
    toast: { fail: "The test could not run" },
  });
  const testRule = client.testMirrorRule.useMutation({
    toast: { fail: "The test could not run" },
  });
  const testTls = client.testTlsHost.useMutation({
    toast: { fail: "The TLS test could not run" },
  });
  const exportBundle = client.exportOfflineBundle.useMutation({
    toast: { fail: "Could not export the offline bundle" },
  });
  const value = readyData(settingsRead);

  return (
    <SettingsPageLayout
      title="Outbound network"
      description="How this instance reaches the internet: proxy, trusted certificates, download mirrors and upstream fallback."
    >
      {settingsRead.state === "error" ? (
        <QueryErrorState
          error={settingsRead.error}
          resource="outbound network settings"
          onRetry={() => void settingsRead.refetch()}
        />
      ) : value === undefined ? (
        <div className="flex justify-center py-8">
          <LoadingSpinner />
        </div>
      ) : (
        <div className="space-y-4">
          <ProxySection
            value={value}
            saving={save.isPending}
            onSave={(patch) => save.mutateAsync(patch)}
          />
          <CertificatesSection
            stored={value.trustedCertificates ?? []}
            described={described ?? []}
            saving={save.isPending}
            inspect={(pem) => inspect.mutateAsync({ pem })}
            onSave={(next) => save.mutateAsync({ trustedCertificates: next })}
          />
          <MirrorsSection
            saved={value.mirrorRules ?? []}
            secretNames={secretNames ?? []}
            saving={save.isPending}
            onSave={(rules) => save.mutateAsync({ mirrorRules: rules })}
            onTest={(input) => testRule.mutateAsync(input)}
          />
          <FallbackSection
            allowed={value.allowDirectFallback ?? true}
            saving={save.isPending}
            hasMirrors={(value.mirrorRules ?? []).length > 0}
            onChange={(allowDirectFallback) =>
              void save.mutateAsync({ allowDirectFallback })
            }
          />
          <TestSection
            testDownload={(url) => testDownload.mutateAsync({ url })}
            testTls={(input) => testTls.mutateAsync(input)}
          />
          <OfflineSection
            artifacts={artifacts ?? []}
            exportBundle={() => exportBundle.mutateAsync({})}
          />
        </div>
      )}
    </SettingsPageLayout>
  );
}
