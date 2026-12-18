import { resolveOutboundCaIf } from "@checkstack/backend-api";

/** The TLS slice of an LDAP config. */
export interface LdapTlsConfig {
  rejectUnauthorized: boolean;
  ca?: string | undefined;
  trustCheckstackCertificates?: boolean | undefined;
}

/** TLS options handed to `ldapts` (`ldaps://` only). */
export interface LdapTlsOptions {
  rejectUnauthorized: boolean;
  ca?: string | string[];
}

/**
 * Build the TLS options for ONE LDAP connection. `ldaps://` only (a plain
 * `ldap://` URL gets none). With "Trust Checkstack's certificates" on (the
 * default) the platform's Trusted certificates are merged with the system
 * roots, plus the config's own custom CA. Resolved per connection, never
 * cached, so a certificate added in the UI applies without a restart; a failing
 * provider degrades to the previous behavior (system roots, or the custom CA).
 */
export async function buildLdapTlsOptions({
  url,
  tlsOptions,
}: {
  url: string;
  tlsOptions: LdapTlsConfig;
}): Promise<LdapTlsOptions | undefined> {
  if (!url.trim().startsWith("ldaps://")) return undefined;
  const trusted = await resolveOutboundCaIf({
    trust: tlsOptions.trustCheckstackCertificates,
  });
  const custom = tlsOptions.ca || undefined;
  const ca =
    trusted === undefined ? custom : custom ? [...trusted, custom] : trusted;
  return {
    rejectUnauthorized: tlsOptions.rejectUnauthorized,
    ...(ca === undefined ? {} : { ca }),
  };
}
