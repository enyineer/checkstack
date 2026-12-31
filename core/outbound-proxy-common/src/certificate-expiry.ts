/** Certificates expiring within this many days are flagged as expiring soon. */
export const CERTIFICATE_EXPIRY_WARNING_DAYS = 30;

/** Where a certificate is in its validity window. */
export type CertificateValidity =
  "valid" | "expiring-soon" | "expired" | "not-yet-valid";

const DAY_MS = 86_400_000;

/**
 * Classify a certificate by its validity window. `expiring-soon` means valid
 * now but expiring within `warningDays`. `daysRemaining` is negative once
 * expired (whole days, rounded toward zero).
 */
export function classifyCertificateValidity({
  notBefore,
  notAfter,
  now = new Date(),
  warningDays = CERTIFICATE_EXPIRY_WARNING_DAYS,
}: {
  notBefore: Date;
  notAfter: Date;
  now?: Date;
  warningDays?: number;
}): { validity: CertificateValidity; daysRemaining: number } {
  const daysRemaining = Math.trunc(
    (notAfter.getTime() - now.getTime()) / DAY_MS,
  );
  if (now.getTime() < notBefore.getTime()) {
    return { validity: "not-yet-valid", daysRemaining };
  }
  if (now.getTime() > notAfter.getTime()) {
    return { validity: "expired", daysRemaining };
  }
  if (notAfter.getTime() - now.getTime() <= warningDays * DAY_MS) {
    return { validity: "expiring-soon", daysRemaining };
  }
  return { validity: "valid", daysRemaining };
}
