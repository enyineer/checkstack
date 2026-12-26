import {
  defineTransportPlugin,
  type TransportClient,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/** Ask the registry (via RDAP) about one domain. */
export interface DomainLookupRequest {
  domain: string;
}

/**
 * What the registry said about the domain. The registry answering - even with
 * "no such domain" (HTTP 404) - is a completed probe. `error` is reserved for
 * "no usable answer": no RDAP service for the TLD, a timeout, a rate limit or a
 * server error.
 */
export interface DomainLookupResult {
  /** `false` when the registry has no such domain (RDAP 404). */
  registered: boolean;
  /** ISO timestamp of the registration expiry, when the registry publishes one. */
  expiresAt?: string;
  /** Whole days until expiry; negative once expired. Computed per run. */
  daysRemaining?: number;
  registeredAt?: string;
  lastChangedAt?: string;
  registrar?: string;
  /** RDAP status values, e.g. `client transfer prohibited`. */
  statuses: string[];
  nameservers: string[];
  /** The RDAP base URL that answered (from the IANA bootstrap). */
  rdapServer?: string;
  /** The answer came from the shared cache instead of the registry. */
  cached: boolean;
  error?: string;
}

export type DomainTransportClient = TransportClient<
  DomainLookupRequest,
  DomainLookupResult
>;

/**
 * The Domain strategy plugin, typed by its transport client. Collectors list
 * it in `supportedPlugins`; the strategy declares it as its `transport`.
 */
export const domainTransportPlugin = defineTransportPlugin<DomainTransportClient>({
  pluginMetadata,
});
