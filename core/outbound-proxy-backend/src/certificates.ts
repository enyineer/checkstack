import { X509Certificate } from "node:crypto";
import {
  classifyCertificateValidity,
  splitPemCertificates,
  pemProblemMessage,
  type CertificateInfo,
  type InspectCertificatesResult,
} from "@checkstack/outbound-proxy-common";

/** Describe one parsed certificate (subject, issuer, fingerprint, validity). */
export function describeX509({
  certificate,
  now = new Date(),
}: {
  certificate: X509Certificate;
  now?: Date;
}): CertificateInfo {
  const notBefore = new Date(certificate.validFrom);
  const notAfter = new Date(certificate.validTo);
  const { validity, daysRemaining } = classifyCertificateValidity({
    notBefore,
    notAfter,
    now,
  });
  return {
    subject: certificate.subject.replaceAll("\n", ", "),
    issuer: certificate.issuer.replaceAll("\n", ", "),
    fingerprint256: certificate.fingerprint256,
    serialNumber: certificate.serialNumber,
    notBefore: notBefore.toISOString(),
    notAfter: notAfter.toISOString(),
    validity,
    daysRemaining,
    isCa: certificate.ca,
    selfSigned: certificate.subject === certificate.issuer,
  };
}

/** Describe a stored PEM certificate; throws when it does not parse. */
export function describePem({
  pem,
  now,
}: {
  pem: string;
  now?: Date;
}): CertificateInfo {
  return describeX509({ certificate: new X509Certificate(pem), now });
}

/**
 * Check pasted PEM text and describe every certificate in it. Refuses private
 * keys and anything that does not parse as a certificate. Stores nothing.
 */
export function inspectPemText({
  text,
  now,
}: {
  text: string;
  now?: Date;
}): InspectCertificatesResult {
  const split = splitPemCertificates({ text });
  if (!split.ok) {
    return {
      ok: false,
      message: pemProblemMessage({ problem: split.problem }),
    };
  }
  const certificates: Array<{ pem: string; info: CertificateInfo }> = [];
  for (const pem of split.certificates) {
    try {
      certificates.push({ pem, info: describePem({ pem, now }) });
    } catch {
      return {
        ok: false,
        message:
          "One of the certificates could not be parsed. Check that the text is complete and is an X.509 certificate.",
      };
    }
  }
  return { ok: true, certificates };
}
