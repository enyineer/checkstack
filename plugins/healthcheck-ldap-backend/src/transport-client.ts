import { defineTransportPlugin, type TransportClient } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

export interface TlsPeerSummary {
  protocol: string | undefined;
  authorized: boolean;
  subject: string;
  issuer: string;
  daysRemaining: number;
  selfSigned: boolean;
}

export interface LdapBindOutcome {
  /** A bind DN and password are configured and were sent. */
  attempted: boolean;
  skippedReason: string | undefined;
  bound: boolean;
  /** The LDAP result code: 0 success, 49 invalid credentials, ... */
  resultCode: number | undefined;
  message: string | undefined;
  bindMs: number | undefined;
  /** StartTLS was requested and the server refused it (result code). */
  starttlsRefusedCode: number | undefined;
  secure: boolean;
  tls: TlsPeerSummary | undefined;
}

export interface LdapSearchRequest {
  base: string;
  filter: string;
  scope: "base" | "one" | "sub";
  attributes: string[];
  sizeLimit: number;
  reportEntries: number;
}

export interface LdapSearchOutcome {
  /** The server's result code: 0 success, 32 no such object, 50 insufficient access, ... */
  resultCode: number;
  message: string | undefined;
  resultCount: number;
  sizeLimitExceeded: boolean;
  /** The first entries with the requested attributes, as JSON. */
  entriesJson: string;
  /** Every requested attribute value of the reported entries, flattened. */
  values: string[];
  searchMs: number;
}

export type LdapRequest =
  | { action: "bind" }
  | { action: "search"; search: LdapSearchRequest };

export type LdapResponse =
  | { action: "bind"; bind: LdapBindOutcome }
  | { action: "search"; search: LdapSearchOutcome };

export type LdapTransportClient = TransportClient<LdapRequest, LdapResponse>;

export const ldapTransportPlugin = defineTransportPlugin<LdapTransportClient>({
  pluginMetadata,
});
