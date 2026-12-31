/**
 * Built-in result viewer kinds. A collector picks one in its result contract
 * (`defineCollectorResult({ viewer })`); the frontend's `ResultViewerSlot`
 * renders a custom view for the kind and falls back to the generic viewer,
 * then Raw. Each kind is typed with the result shape it reads, so a collector
 * whose result lacks those fields cannot pick it (compile error).
 */
import { pluginMetadata } from "./plugin-metadata";
import { defineResultViewerKind } from "@checkstack/common";

/**
 * TLS certificate chain. `chain` is the JSON text of
 * {@link TlsChainEntry}[] (leaf first), captured with the run.
 */
export const tlsCertificateChainViewer = defineResultViewerKind<{
  subject: string;
  issuer: string;
  validTo: string;
  daysRemaining: number;
  chain?: string;
}>({ plugin: pluginMetadata,
id: "tlsCertificateChain" });

/** One certificate of a TLS chain, as serialized into the `chain` field. */
export interface TlsChainEntry {
  subject: string;
  issuer: string;
  validFrom: string;
  validTo: string;
  /** SHA-256 fingerprint, colon separated. */
  fingerprint?: string;
  /** Subject alternative names, e.g. "DNS:example.com, DNS:www.example.com". */
  altNames?: string;
  selfSigned: boolean;
}

/** DNS records: the resolved values of one lookup. */
export const dnsRecordsViewer = defineResultViewerKind<{
  values: string[];
}>({ plugin: pluginMetadata,
id: "dnsRecords" });

/**
 * SQL result grid. `rows` is the JSON text of the first rows the query
 * returned (an array of column -> value objects), captured with the run.
 */
export const sqlResultGridViewer = defineResultViewerKind<{
  rowCount: number;
  rows?: string;
}>({ plugin: pluginMetadata,
id: "sqlResultGrid" });

/** Every built-in viewer kind id, for the frontend registry and guards. */
export const BUILT_IN_RESULT_VIEWER_IDS = [
  tlsCertificateChainViewer.id,
  dnsRecordsViewer.id,
  sqlResultGridViewer.id,
] as const;

/** How many rows a SQL collector captures for the result grid. */
export const SQL_RESULT_GRID_MAX_ROWS = 50;

/**
 * Serialize the first rows of a SQL result for the result grid. Keeps at most
 * {@link SQL_RESULT_GRID_MAX_ROWS} rows and never throws: bigint values become
 * strings, and anything JSON cannot encode is dropped by `JSON.stringify`.
 */
export function serializeSqlRows({
  rows,
  maxRows = SQL_RESULT_GRID_MAX_ROWS,
}: {
  rows: readonly unknown[];
  maxRows?: number;
}): string {
  try {
    return JSON.stringify(rows.slice(0, maxRows), (_key, value: unknown) =>
      typeof value === "bigint" ? value.toString() : value,
    );
  } catch {
    return "[]";
  }
}
