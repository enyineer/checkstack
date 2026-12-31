import { defineTransportPlugin, type TransportClient } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * TLS inspection request.
 */
export interface TlsInspectRequest {
  /** Action to perform (inspect is the default and only action for now) */
  action?: "inspect";
}

/**
 * TLS certificate information.
 */
export interface TlsCertificateInfo {
  isValid: boolean;
  isSelfSigned: boolean;
  issuer: string;
  subject: string;
  validFrom: string;
  validTo: string;
  daysUntilExpiry: number;
  daysRemaining: number; // Alias for daysUntilExpiry
  /** The check's own minimum ("Minimum days before expiry"). */
  minDaysUntilExpiry?: number;
  /** Negotiated protocol, e.g. `TLSv1.3`. */
  protocol?: string;
  /** Negotiated cipher suite name, e.g. `TLS_AES_128_GCM_SHA256`. */
  cipher?: string;
  /**
   * Does the presented certificate cover the name the handshake asked for (the
   * SNI server name, or the host)? Unset when the client cannot tell.
   */
  hostnameMatch?: boolean;
  /** JSON text of the certificate chain (`TlsChainEntry[]`, leaf first). */
  chain?: string;
  error?: string;
}

/**
 * TLS transport client for certificate inspection.
 */
export type TlsTransportClient = TransportClient<
  TlsInspectRequest,
  TlsCertificateInfo
>;

/**
 * The TLS strategy plugin, typed by its transport client. Collectors list
 * it in `supportedPlugins`; the strategy declares it as its `transport`.
 */
export const tlsTransportPlugin = defineTransportPlugin<TlsTransportClient>({
  pluginMetadata,
});
