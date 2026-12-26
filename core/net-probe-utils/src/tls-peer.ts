import type { TLSSocket } from "node:tls";

/** What a finished TLS handshake tells a health check about the peer. */
export interface TlsPeerInfo {
  /** `TLSv1.3` etc. */
  protocol: string | undefined;
  cipher: string | undefined;
  /** The certificate chain verified against the trusted CA list. */
  authorized: boolean;
  /** Why verification failed, when it did (`DEPTH_ZERO_SELF_SIGNED_CERT`, ...). */
  authorizationError: string | undefined;
  subject: string;
  issuer: string;
  validFrom: string;
  validTo: string;
  /** Whole days until `validTo`; negative once expired. */
  daysRemaining: number;
  selfSigned: boolean;
  fingerprint256: string;
}

const MS_PER_DAY = 86_400_000;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function nameOf({
  name,
}: {
  name: { CN?: string | string[]; O?: string | string[] } | undefined;
}): string {
  return first(name?.CN) ?? first(name?.O) ?? "Unknown";
}

/**
 * Describe the peer certificate of an established TLS socket. Pure aside from
 * reading the socket; `now` is injectable for tests.
 */
export function describeTlsPeer({
  socket,
  now = Date.now(),
}: {
  socket: TLSSocket;
  now?: number;
}): TlsPeerInfo {
  const cert = socket.getPeerCertificate();
  const validTo = new Date(cert.valid_to);
  const subject = nameOf({ name: cert.subject });
  const issuer = nameOf({ name: cert.issuer });
  const error = socket.authorizationError;
  return {
    protocol: socket.getProtocol() ?? undefined,
    cipher: socket.getCipher()?.name,
    authorized: socket.authorized,
    authorizationError: error ? String(error) : undefined,
    subject,
    issuer,
    validFrom: cert.valid_from,
    validTo: cert.valid_to,
    daysRemaining: Number.isNaN(validTo.getTime())
      ? 0
      : Math.floor((validTo.getTime() - now) / MS_PER_DAY),
    selfSigned: subject === issuer,
    fingerprint256: cert.fingerprint256,
  };
}
