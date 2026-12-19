import { defineTransportPlugin, type TransportClient } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/** What the SMTP conversation learned before any collector ran. */
export interface SmtpSessionInfo {
  /** 220 means ready; anything else (421, 554, ...) is the server's answer. */
  bannerCode: number;
  banner: string;
  /** Undefined when the server never accepted a greeting (no EHLO sent). */
  ehloCode: number | undefined;
  /** EHLO extension keywords, upper-cased. */
  capabilities: string[];
  supportsStarttls: boolean;
  authMechanisms: string[];
  maxMessageSizeBytes: number | undefined;
  /** STARTTLS was requested by config and the server was asked for it. */
  starttlsAttempted: boolean;
  /** The server's answer to STARTTLS (220 = go ahead). */
  starttlsCode: number | undefined;
  /** The connection is encrypted (implicit TLS or a successful STARTTLS). */
  secure: boolean;
  tls: TlsPeerSummary | undefined;
  greetingMs: number;
  ehloMs: number | undefined;
}

export interface TlsPeerSummary {
  protocol: string | undefined;
  authorized: boolean;
  subject: string;
  issuer: string;
  daysRemaining: number;
  selfSigned: boolean;
}

export interface SmtpAuthOutcome {
  /** Credentials were sent to the server. */
  attempted: boolean;
  /** Why nothing was sent (no credentials, unencrypted, no mechanism). */
  skippedReason: string | undefined;
  mechanism: string | undefined;
  /** The server's final reply code (235 = accepted, 535 = rejected, ...). */
  code: number | undefined;
  message: string | undefined;
  authenticated: boolean;
  authMs: number | undefined;
}

export interface SmtpEnvelopeOutcome {
  mailFromCode: number;
  /** Undefined when MAIL FROM was refused, so RCPT was never tried. */
  rcptCode: number | undefined;
  rcptMessage: string | undefined;
}

export type SmtpRequest =
  | { action: "session" }
  | { action: "auth" }
  | { action: "envelope"; from: string; to: string };

export type SmtpResponse =
  | { action: "session"; session: SmtpSessionInfo }
  | { action: "auth"; auth: SmtpAuthOutcome }
  | { action: "envelope"; envelope: SmtpEnvelopeOutcome };

export type SmtpTransportClient = TransportClient<SmtpRequest, SmtpResponse>;

/** The SMTP strategy plugin, typed by its transport client. */
export const smtpTransportPlugin = defineTransportPlugin<SmtpTransportClient>({
  pluginMetadata,
});
