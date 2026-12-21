import {
  healthResultBoolean,
  healthResultNumber,
  healthResultString,
} from "./zod-health-result";

/**
 * Result fields every TLS-capable protocol check (SMTP, IMAP, POP3, LDAP,
 * MQTT, WebSocket, ...) reports about its TLS session, so they chart and
 * assert the same way. Spread into a collector's `healthResultSchema({...})`.
 *
 * The TLS fields are optional because a plain-text session has no TLS data.
 * A certificate that fails verification is reported here (`certValid: false`)
 * when the check is configured not to verify; with verification on, an
 * untrusted certificate is a handshake that cannot complete (a transport
 * failure), not a metric.
 */
export function tlsSessionResultFields() {
  return {
    tlsEstablished: healthResultBoolean({
      "x-chart-type": "boolean",
      "x-chart-label": "Encrypted",
      "x-chart-true-label": "TLS",
      "x-chart-false-label": "plain text",
      "x-chart-priority": 40,
      "x-chart-good-direction": "up",
      // A flip from encrypted to plain text is a real regression worth a
      // debounced alert.
      "x-anomaly-enabled": true,
      "x-anomaly-direction": "dominance",
      "x-anomaly-confirmation-window": 3,
    }),
    tlsProtocol: healthResultString({
      "x-chart-type": "text",
      "x-chart-label": "TLS version",
      "x-anomaly-enabled": false,
    }).optional(),
    certValid: healthResultBoolean({
      "x-chart-type": "boolean",
      "x-chart-label": "Certificate valid",
      "x-chart-true-label": "valid",
      "x-chart-false-label": "invalid",
      "x-chart-priority": 50,
      "x-chart-good-direction": "up",
      "x-anomaly-enabled": true,
      "x-anomaly-direction": "dominance",
      "x-anomaly-confirmation-window": 3,
    }).optional(),
    certSelfSigned: healthResultBoolean({
      "x-chart-type": "boolean",
      "x-chart-label": "Self-signed",
      "x-chart-true-label": "self-signed",
      "x-chart-false-label": "CA-signed",
      // A constant property of the endpoint; a swapped certificate surfaces
      // through certValid.
      "x-anomaly-enabled": false,
    }).optional(),
    certSubject: healthResultString({
      "x-chart-type": "text",
      "x-chart-label": "Certificate subject",
      "x-anomaly-enabled": false,
    }).optional(),
    certIssuer: healthResultString({
      "x-chart-type": "text",
      "x-chart-label": "Certificate issuer",
      "x-anomaly-enabled": false,
    }).optional(),
    // Days remaining drops by exactly one per day: deterministic, so a learned
    // baseline is the wrong tool. It is a static threshold (an assertion).
    certDaysRemaining: healthResultNumber({
      "x-chart-type": "line",
      "x-chart-label": "Certificate days remaining",
      "x-chart-unit": "days",
      "x-chart-priority": 45,
      "x-chart-good-direction": "up",
      "x-anomaly-enabled": false,
    }).optional(),
  };
}

/** The assertable declarations that go with {@link tlsSessionResultFields}. */
export const tlsSessionAssertable = {
  tlsEstablished: { label: "Encrypted (TLS)", symptom: "is not encrypted", kind: "boolean" },
  tlsProtocol: { label: "TLS version", symptom: "uses an unexpected TLS version", kind: "string" },
  certValid: { label: "Certificate valid", symptom: "has an invalid certificate", kind: "boolean" },
  certSelfSigned: { label: "Certificate self-signed", symptom: "has a self-signed certificate", kind: "boolean" },
  certSubject: { label: "Certificate subject", symptom: "has an unexpected certificate subject", kind: "string" },
  certIssuer: { label: "Certificate issuer", symptom: "has an unexpected certificate issuer", kind: "string" },
  certDaysRemaining: {
    label: "Certificate days remaining",
    symptom: "has a certificate close to expiring",
    kind: "number",
    unit: "days",
  },
} as const;

/** Minimal peer description (what `describeTlsPeer` returns) this maps from. */
export interface TlsSessionPeer {
  protocol: string | undefined;
  authorized: boolean;
  subject: string;
  issuer: string;
  daysRemaining: number;
  selfSigned: boolean;
}

/**
 * Map a TLS peer description to the result fields above, or the plain-text
 * values (`tlsEstablished: false`, nothing else) when there is no TLS.
 */
export function tlsSessionResultValues({
  peer,
}: {
  peer: TlsSessionPeer | undefined;
}): {
  tlsEstablished: boolean;
  tlsProtocol?: string;
  certValid?: boolean;
  certSelfSigned?: boolean;
  certSubject?: string;
  certIssuer?: string;
  certDaysRemaining?: number;
} {
  if (!peer) return { tlsEstablished: false };
  return {
    tlsEstablished: true,
    ...(peer.protocol === undefined ? {} : { tlsProtocol: peer.protocol }),
    certValid: peer.authorized,
    certSelfSigned: peer.selfSigned,
    certSubject: peer.subject,
    certIssuer: peer.issuer,
    certDaysRemaining: peer.daysRemaining,
  };
}
