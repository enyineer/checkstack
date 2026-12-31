import { boundedFetch } from "@checkstack/backend-api";
import { X509Certificate } from "node:crypto";
import * as samlify from "samlify";
import {
  extractErrorMessage,
  type ConnectionTestOutcome,
} from "@checkstack/common";
import { fetchIdpMetadata } from "./helpers";

/** The slice of a SAML config the connection test reads. */
export interface SamlTestConfig {
  idpMetadataUrl?: string | undefined;
  idpMetadata?: string | undefined;
  idpEntityId?: string | undefined;
  idpSingleSignOnUrl?: string | undefined;
  idpCertificate?: string | undefined;
  signAuthnRequest?: boolean | undefined;
  spPrivateKey?: string | undefined;
}

/** Shown when the identity provider demands signed requests and ours are not. */
export const SIGNED_REQUESTS_REQUIRED_MESSAGE =
  "Your identity provider requires signed sign-in requests. Turn on Sign requests and add the service provider's private key and certificate.";

/** A certificate that expires within this many days is flagged. */
export const CERT_EXPIRY_WARNING_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Parse a PEM block or the bare base64 body a metadata file carries. */
export function parseCertificate({ value }: { value: string }): X509Certificate {
  const trimmed = value.trim();
  if (trimmed.includes("BEGIN CERTIFICATE")) return new X509Certificate(trimmed);
  return new X509Certificate(Buffer.from(trimmed.replaceAll(/\s+/g, ""), "base64"));
}

/** "expires on 2027-03-01 (in 74 days)" / "expired on ... (12 days ago)". */
export function describeCertExpiry({
  certificate,
  now,
}: {
  certificate: X509Certificate;
  now: Date;
}): { text: string; expired: boolean; soon: boolean } {
  const validTo = new Date(certificate.validTo);
  const days = Math.floor((validTo.getTime() - now.getTime()) / DAY_MS);
  const date = validTo.toISOString().slice(0, 10);
  if (validTo.getTime() <= now.getTime()) {
    const ago = Math.abs(days);
    return { text: `expired on ${date} (${ago} ${ago === 1 ? "day" : "days"} ago)`, expired: true, soon: false };
  }
  return {
    text: `expires on ${date} (in ${days} ${days === 1 ? "day" : "days"})`,
    expired: false,
    soon: days < CERT_EXPIRY_WARNING_DAYS,
  };
}

/**
 * Check a draft SAML configuration without a sign-in. With a metadata URL it is
 * fetched fresh (never from the cache) and parsed; with metadata XML that is
 * parsed; with a manual SSO URL plus certificate those are validated. Reports
 * the identity provider's entity ID and when its signing certificate expires.
 * A fetch or parse failure and an expired certificate are `ok: false`; this
 * function does not throw.
 *
 * Entry point for the real-protocol tests (Keycloak): pass the parsed config.
 */
export async function testSamlConfig({
  config,
  fetchImpl = boundedFetch,
  now = () => new Date(),
}: {
  config: SamlTestConfig;
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
  now?: () => Date;
}): Promise<ConnectionTestOutcome> {
  let metadataXml = config.idpMetadata;
  let source = "metadata you pasted";
  if (!metadataXml && config.idpMetadataUrl) {
    source = `metadata from ${config.idpMetadataUrl}`;
    try {
      metadataXml = await fetchIdpMetadata({ url: config.idpMetadataUrl, cache: undefined, fetchImpl });
    } catch (error) {
      return {
        ok: false,
        message: `Could not fetch the identity provider metadata from ${config.idpMetadataUrl}.`,
        details: extractErrorMessage(error, "Unknown error"),
      };
    }
  }

  if (metadataXml) return checkMetadata({ xml: metadataXml, source, now: now(), config });
  if (config.idpSingleSignOnUrl && config.idpCertificate) {
    return checkManual({ config, now: now() });
  }
  return {
    ok: false,
    message:
      "Give the identity provider metadata (a URL or the XML), or both the sign-on URL and the certificate.",
  };
}

function checkMetadata({
  xml,
  source,
  now,
  config,
}: {
  xml: string;
  source: string;
  now: Date;
  config: SamlTestConfig;
}): ConnectionTestOutcome {
  let entityId: string;
  let wantsSignedRequests: boolean;
  let certificates: string[];
  try {
    const idp = samlify.IdentityProvider({ metadata: xml });
    entityId = idp.entityMeta.getEntityID();
    wantsSignedRequests = idp.entityMeta.isWantAuthnRequestsSigned();
    const signing = idp.entityMeta.getX509Certificate("signing");
    certificates = (Array.isArray(signing) ? signing : [signing]).filter(
      (value): value is string => typeof value === "string" && value.trim() !== "",
    );
  } catch (error) {
    return {
      ok: false,
      message: `The ${source} is not valid SAML identity provider metadata.`,
      details: extractErrorMessage(error, "Unknown error"),
    };
  }
  if (!entityId) {
    return { ok: false, message: `The ${source} is not valid SAML identity provider metadata: it has no entity ID.` };
  }
  // samlify refuses to build an unsigned request against such metadata
  // (ERR_METADATA_CONFLICT_REQUEST_SIGNED_FLAG), so /saml/login would fail.
  if (wantsSignedRequests && (!config.signAuthnRequest || !config.spPrivateKey?.trim())) {
    return {
      ok: false,
      message: SIGNED_REQUESTS_REQUIRED_MESSAGE,
      details: `Source: ${source}\nEntity ID: ${entityId}\nThe metadata sets WantAuthnRequestsSigned="true".`,
    };
  }
  return withCertificates({
    prefix: `Read the identity provider metadata. Entity ID: ${entityId}.`,
    certificates,
    now,
    details: `Source: ${source}\nEntity ID: ${entityId}`,
  });
}

function checkManual({ config, now }: { config: SamlTestConfig; now: Date }): ConnectionTestOutcome {
  try {
    new URL(config.idpSingleSignOnUrl ?? "");
  } catch {
    return { ok: false, message: "The identity provider sign-on URL is not a valid URL." };
  }
  return withCertificates({
    prefix: `Using the manual settings${config.idpEntityId ? ` for ${config.idpEntityId}` : ""}. The sign-on URL is valid.`,
    certificates: config.idpCertificate ? [config.idpCertificate] : [],
    now,
    details: `Sign-on URL: ${config.idpSingleSignOnUrl}`,
  });
}

function withCertificates({
  prefix,
  certificates,
  now,
  details,
}: {
  prefix: string;
  certificates: string[];
  now: Date;
  details: string;
}): ConnectionTestOutcome {
  if (certificates.length === 0) {
    return {
      ok: false,
      message: `${prefix} It carries no signing certificate, so assertions cannot be verified.`,
      details,
    };
  }
  const described: Array<{ text: string; expired: boolean; soon: boolean }> = [];
  for (const value of certificates) {
    try {
      described.push(describeCertExpiry({ certificate: parseCertificate({ value }), now }));
    } catch (error) {
      return {
        ok: false,
        message: `${prefix} The signing certificate could not be read.`,
        details: `${details}\n${extractErrorMessage(error, "Unknown error")}`,
      };
    }
  }
  // Providers publish a second certificate while rolling the key: the sign-in
  // works as long as one is valid, so judge by the one that lasts longest.
  const valid = described.filter((entry) => !entry.expired);
  const certDetails = `${details}\n${described.map((entry) => `Signing certificate ${entry.text}`).join("\n")}`;
  if (valid.length === 0) {
    return {
      ok: false,
      message: `${prefix} The signing certificate ${described[0]!.text}. Get the current one from your identity provider.`,
      details: certDetails,
    };
  }
  const best = valid.every((entry) => entry.soon) ? valid[0]! : valid.find((entry) => !entry.soon)!;
  return {
    ok: true,
    message: `${prefix} The signing certificate ${best.text}.${best.soon ? " Renew it soon, or sign-in stops when it expires." : ""}`,
    details: certDetails,
  };
}
