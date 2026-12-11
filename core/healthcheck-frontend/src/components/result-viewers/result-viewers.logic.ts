/**
 * Pure models of the built-in custom result viewers (TLS certificate chain,
 * DNS records, SQL result grid). The components only lay these out; the
 * parsing of stored (dynamic) results and every derived figure live here so
 * they are unit-tested (`result-viewers.logic.test.ts`).
 */
import {
  DnsRecordsViewSchema,
  SqlResultGridViewSchema,
  TlsCertificateViewSchema,
} from "@checkstack/healthcheck-common";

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
    ...(data.isSelfSigned === undefined ? {} : { isSelfSigned: data.isSelfSigned }),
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
