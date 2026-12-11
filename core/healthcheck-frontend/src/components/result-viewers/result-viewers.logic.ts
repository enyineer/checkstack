/**
 * Pure models of the built-in custom result viewers (TLS certificate chain,
 * DNS records, SQL result grid). The components only lay these out; the
 * parsing of stored (dynamic) results and every derived figure live here so
 * they are unit-tested (`result-viewers.logic.test.ts`).
 */
import { z } from "zod";

/**
 * Collectors capture structured detail (the TLS chain, SQL rows) as JSON text
 * in an ephemeral string field; older or third-party results may carry the
 * array itself. Accept both, and treat unparsable text as absent.
 */
function jsonOrValue(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
}

/** Lenient: an entry that does not parse is dropped, not the whole chain. */
function lenientArray<T extends z.ZodType>(item: T) {
  return z.preprocess(
    jsonOrValue,
    z
      .array(z.unknown())
      .transform((entries) =>
        entries.flatMap((entry) => {
          const parsed = item.safeParse(entry);
          return parsed.success ? [parsed.data as z.infer<T>] : [];
        }),
      )
      .optional()
      .catch(undefined),
  );
}

const TlsChainEntrySchema = z.object({
  subject: z.string().optional(),
  issuer: z.string().optional(),
  validFrom: z.string().optional(),
  validTo: z.string().optional(),
  fingerprint: z.string().optional(),
  altNames: z.string().optional(),
  selfSigned: z.boolean().optional(),
});

const TlsCertificateViewSchema = z.object({
  subject: z.string().optional(),
  issuer: z.string().optional(),
  validFrom: z.string().optional(),
  validTo: z.string().optional(),
  daysRemaining: z.number().optional(),
  valid: z.boolean().optional(),
  isSelfSigned: z.boolean().optional(),
  /** Leaf first, then intermediates, then the root (JSON text or an array). */
  chain: lenientArray(TlsChainEntrySchema),
});

const DnsRecordsViewSchema = z.object({
  recordType: z.string().optional(),
  values: z.array(z.string()).optional(),
  recordCount: z.number().optional(),
  resolutionTimeMs: z.number().optional(),
});

const SqlResultGridViewSchema = z.object({
  columns: z.array(z.string()).optional(),
  /** The first rows (JSON text or an array of column -> value objects). */
  rows: lenientArray(z.record(z.string(), z.unknown())),
  rowCount: z.number().optional(),
  executionTimeMs: z.number().optional(),
});

/** Expiry tone of a certificate: plenty of time, renew soon, or expired. */
export type ExpiryTone = "ok" | "warning" | "expired" | "unknown";

export function expiryTone({ daysRemaining }: { daysRemaining?: number }): ExpiryTone {
  if (daysRemaining === undefined) return "unknown";
  if (daysRemaining < 0) return "expired";
  if (daysRemaining <= 14) return "warning";
  return "ok";
}

export interface TlsChainEntry {
  role: "Leaf" | "Intermediate" | "Root";
  subject?: string;
  issuer?: string;
  validFrom?: string;
  validTo?: string;
  fingerprint?: string;
  altNames?: string;
  selfSigned?: boolean;
}

export interface TlsChainModel {
  entries: TlsChainEntry[];
  daysRemaining?: number;
  tone: ExpiryTone;
  valid?: boolean;
  isSelfSigned?: boolean;
}

/**
 * The chain to show, leaf first. Collectors that report only the leaf yield a
 * one-entry chain. Undefined when the value is not a certificate result.
 */
export function buildTlsChainModel(value: unknown): TlsChainModel | undefined {
  const parsed = TlsCertificateViewSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const data = parsed.data;
  const chain = data.chain && data.chain.length > 0
    ? data.chain
    : data.subject || data.issuer
      ? [{ subject: data.subject, issuer: data.issuer, validFrom: data.validFrom, validTo: data.validTo }]
      : [];
  if (chain.length === 0) return undefined;
  const entries = chain.map((cert, index): TlsChainEntry => ({
    role: index === 0 ? "Leaf" : index === chain.length - 1 ? "Root" : "Intermediate",
    ...cert,
  }));
  return {
    entries,
    ...(data.daysRemaining === undefined ? {} : { daysRemaining: data.daysRemaining }),
    tone: expiryTone({ daysRemaining: data.daysRemaining }),
    ...(data.valid === undefined ? {} : { valid: data.valid }),
    ...(data.isSelfSigned === undefined
      ? entries[0]?.selfSigned === undefined
        ? {}
        : { isSelfSigned: entries[0].selfSigned }
      : { isSelfSigned: data.isSelfSigned }),
  };
}

export interface DnsRecordsModel {
  recordType?: string;
  values: string[];
  recordCount: number;
  resolutionTimeMs?: number;
}

export function buildDnsRecordsModel(value: unknown): DnsRecordsModel | undefined {
  const parsed = DnsRecordsViewSchema.safeParse(value);
  if (!parsed.success || parsed.data.values === undefined) return undefined;
  const values = parsed.data.values;
  return {
    ...(parsed.data.recordType ? { recordType: parsed.data.recordType } : {}),
    values,
    recordCount: parsed.data.recordCount ?? values.length,
    ...(parsed.data.resolutionTimeMs === undefined
      ? {}
      : { resolutionTimeMs: parsed.data.resolutionTimeMs }),
  };
}

export interface SqlGridModel {
  columns: string[];
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  /** Rows the collector returned beyond those shown. */
  hiddenRows: number;
  executionTimeMs?: number;
}

/** Display text of one SQL cell (null stays visible as NULL). */
export function sqlCellText(value: unknown): string {
  if (value === null) return "NULL";
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value) ?? String(value);
}

/**
 * The grid: the declared columns, else the union of row keys in first-seen
 * order. Rows are capped at `maxRows`. Undefined when the result carries no
 * rows (a rowCount-only result renders in the generic viewer).
 */
export function buildSqlGridModel({
  value,
  maxRows = 200,
}: {
  value: unknown;
  maxRows?: number;
}): SqlGridModel | undefined {
  const parsed = SqlResultGridViewSchema.safeParse(value);
  if (!parsed.success || parsed.data.rows === undefined) return undefined;
  const rows = parsed.data.rows;
  let columns = parsed.data.columns;
  if (!columns || columns.length === 0) {
    const seen = new Set<string>();
    for (const row of rows) for (const key of Object.keys(row)) seen.add(key);
    columns = [...seen];
  }
  const rowCount = parsed.data.rowCount ?? rows.length;
  const shown = rows.slice(0, maxRows);
  return {
    columns,
    rows: shown,
    rowCount,
    hiddenRows: Math.max(0, rowCount - shown.length),
    ...(parsed.data.executionTimeMs === undefined
      ? {}
      : { executionTimeMs: parsed.data.executionTimeMs }),
  };
}
