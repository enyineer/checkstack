/**
 * Result viewer kinds for built-in collectors. A collector names one on its
 * result contract (`defineCollectorResult({ viewer })`); the frontend renders
 * it with the highest-ranked `ResultViewerSlot` filler registered for that
 * kind, falling back to the generic `ResultViewer`, then Raw.
 *
 * The shapes are deliberately minimal and all-optional: a viewer reads only
 * what it needs, and `defineCollectorResult` checks the collector's result is
 * assignable to it. The schemas below are what a viewer parses at runtime
 * (stored results are dynamic data).
 */
import { defineResultViewerKind } from "@checkstack/common";
import { z } from "zod";

export const TlsCertificateViewSchema = z.object({
  subject: z.string().optional(),
  issuer: z.string().optional(),
  validFrom: z.string().optional(),
  validTo: z.string().optional(),
  daysRemaining: z.number().optional(),
  valid: z.boolean().optional(),
  isSelfSigned: z.boolean().optional(),
  /** Leaf first, then intermediates, then the root (when the collector reports it). */
  chain: z
    .array(
      z.object({
        subject: z.string().optional(),
        issuer: z.string().optional(),
        validFrom: z.string().optional(),
        validTo: z.string().optional(),
        fingerprint: z.string().optional(),
      }),
    )
    .optional(),
});
export type TlsCertificateView = z.infer<typeof TlsCertificateViewSchema>;

export const DnsRecordsViewSchema = z.object({
  recordType: z.string().optional(),
  values: z.array(z.string()).optional(),
  recordCount: z.number().optional(),
  resolutionTimeMs: z.number().optional(),
});
export type DnsRecordsView = z.infer<typeof DnsRecordsViewSchema>;

export const SqlResultGridViewSchema = z.object({
  columns: z.array(z.string()).optional(),
  rows: z.array(z.record(z.string(), z.unknown())).optional(),
  rowCount: z.number().optional(),
  executionTimeMs: z.number().optional(),
});
export type SqlResultGridView = z.infer<typeof SqlResultGridViewSchema>;

export const tlsCertificateChainViewer = defineResultViewerKind<TlsCertificateView>({
  id: "tlsCertificateChain",
});
export const dnsRecordsViewer = defineResultViewerKind<DnsRecordsView>({
  id: "dnsRecords",
});
export const sqlResultGridViewer = defineResultViewerKind<SqlResultGridView>({
  id: "sqlResultGrid",
});
