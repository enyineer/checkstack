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
export interface ImapSessionInfo {
  /** The server greeting line (`* OK ...`), without the status word. */
  greeting: string | undefined;
  capabilities: string[];
  supportsStarttls: boolean | undefined;
  secure: boolean;
  tls: TlsPeerSummary | undefined;
  /** Credentials were sent to the server. */
  authAttempted: boolean;
  /** Why nothing was sent (no credentials, unencrypted connection). */
  authSkippedReason: string | undefined;
  authenticated: boolean;
  /** The server's refusal text (`[AUTHENTICATIONFAILED] Invalid credentials`). */
  authResponse: string | undefined;
  /** STARTTLS was required but the server did not offer it. */
  starttlsMissing: boolean;
  connectMs: number;
  loginMs: number | undefined;
}

export interface ImapMailboxFilter {
  from?: string;
  subject?: string;
  unseenOnly: boolean;
  /** Only count messages that arrived within this many minutes. */
  maxAgeMinutes?: number;
}

export interface ImapMailboxOutcome {
  /** The server knows the mailbox. A missing mailbox is the server's answer. */
  mailboxExists: boolean;
  messages: number | undefined;
  unseen: number | undefined;
  uidNext: number | undefined;
  /** Messages matching the filter (only when a filter is set). */
  matchingCount: number | undefined;
  /** Age of the newest matching message in seconds. */
  newestMatchAgeSeconds: number | undefined;
  /** The server answered the search with NO or BAD: the matches are unknown. */
  searchRefused?: boolean;
}

export type ImapRequest =
  | { action: "session" }
  | { action: "mailbox"; path: string; filter: ImapMailboxFilter | undefined };

export type ImapResponse =
  | { action: "session"; session: ImapSessionInfo }
  | { action: "mailbox"; mailbox: ImapMailboxOutcome };

export type ImapTransportClient = TransportClient<ImapRequest, ImapResponse>;

export const imapTransportPlugin = defineTransportPlugin<ImapTransportClient>({
  pluginMetadata,
});
