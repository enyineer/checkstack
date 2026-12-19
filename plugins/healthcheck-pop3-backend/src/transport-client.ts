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

/** What connecting (and signing in) learned, before any collector ran. */
export interface Pop3SessionInfo {
  /** The `+OK` / `-ERR` greeting line. */
  greeting: string;
  greetingOk: boolean;
  capabilities: string[];
  supportsStls: boolean | undefined;
  secure: boolean;
  tls: TlsPeerSummary | undefined;
  authAttempted: boolean;
  authSkippedReason: string | undefined;
  authenticated: boolean;
  authResponse: string | undefined;
  starttlsMissing: boolean;
  connectMs: number;
  loginMs: number | undefined;
}

export interface Pop3MailboxOutcome {
  /** Messages in the maildrop (STAT). */
  messages: number;
  /** Total size of the maildrop in bytes. */
  sizeBytes: number;
}

export type Pop3Request = { action: "session" } | { action: "mailbox" };

export type Pop3Response =
  | { action: "session"; session: Pop3SessionInfo }
  | { action: "mailbox"; mailbox: Pop3MailboxOutcome };

export type Pop3TransportClient = TransportClient<Pop3Request, Pop3Response>;

export const pop3TransportPlugin = defineTransportPlugin<Pop3TransportClient>({
  pluginMetadata,
});
