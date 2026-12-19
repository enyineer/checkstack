import { z } from "zod";

/** What the platform shows about one certificate. */
export const CertificateInfoSchema = z.object({
  subject: z.string(),
  issuer: z.string(),
  /** SHA-256 fingerprint, upper-case hex with colons. */
  fingerprint256: z.string(),
  serialNumber: z.string(),
  notBefore: z.string(),
  notAfter: z.string(),
  validity: z.enum(["valid", "expiring-soon", "expired", "not-yet-valid"]),
  daysRemaining: z.number().int(),
  isCa: z.boolean(),
  selfSigned: z.boolean(),
});
export type CertificateInfo = z.infer<typeof CertificateInfoSchema>;

export const InspectCertificatesResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    certificates: z.array(
      z.object({ pem: z.string(), info: CertificateInfoSchema }),
    ),
  }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);
export type InspectCertificatesResult = z.infer<
  typeof InspectCertificatesResultSchema
>;

export const DescribedCertificateSchema = z.object({
  id: z.string(),
  name: z.string(),
  info: CertificateInfoSchema.optional(),
  /** Why the stored PEM could not be read (should not happen). */
  error: z.string().optional(),
});
export type DescribedCertificate = z.infer<typeof DescribedCertificateSchema>;

export const TlsTestResultSchema = z.object({
  host: z.string(),
  port: z.number().int(),
  /** Whether the presented chain validates with the CURRENT trust set. */
  validates: z.boolean(),
  /** Why it does not validate (Node/OpenSSL reason), when it does not. */
  error: z.string().optional(),
  hint: z.string().optional(),
  /** The chain the server presented, leaf first. */
  chain: z.array(CertificateInfoSchema),
  /** Whether the connection used a configured proxy. */
  viaProxy: z.boolean(),
});
export type TlsTestResult = z.infer<typeof TlsTestResultSchema>;
