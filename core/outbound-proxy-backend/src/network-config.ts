import type { SettingsService } from "@checkstack/backend-api";
import {
  outboundProxySettings,
  type MirrorRule,
} from "@checkstack/outbound-proxy-common";

/**
 * The network configuration in effect, read from the shared settings row on
 * EVERY use (never memoized here), so a change applies on every pod without a
 * restart. Carries the proxy URL (may hold credentials): never log it, never
 * put it in a shared cache.
 */
export interface NetworkConfig {
  proxyUrl: string | undefined;
  noProxy: string | undefined;
  /** PEM certificates trusted in addition to the system roots. */
  trustedPem: string[];
  rules: MirrorRule[];
  allowDirectFallback: boolean;
}

export async function readNetworkConfig({
  settings,
}: {
  settings: Pick<SettingsService, "get">;
}): Promise<NetworkConfig> {
  const value = await settings.get(outboundProxySettings);
  return {
    proxyUrl: value.proxyUrl,
    noProxy: value.noProxy,
    trustedPem: value.trustedCertificates.map((certificate) => certificate.pem),
    rules: value.mirrorRules,
    allowDirectFallback: value.allowDirectFallback,
  };
}

export type ConfigLoader = () => Promise<NetworkConfig>;
