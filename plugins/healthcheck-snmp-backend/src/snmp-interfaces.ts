import type { SnmpVarbindResult } from "./transport-client";

/** IF-MIB `ifTable` columns (1.3.6.1.2.1.2.2.1.N). */
export const IF_TABLE = "1.3.6.1.2.1.2.2.1";
export const IF_COLUMNS = {
  descr: `${IF_TABLE}.2`,
  operStatus: `${IF_TABLE}.8`,
  inOctets: `${IF_TABLE}.10`,
  inErrors: `${IF_TABLE}.14`,
  outOctets: `${IF_TABLE}.16`,
  outErrors: `${IF_TABLE}.20`,
} as const;

/** IF-MIB `ifXTable` columns: names and 64-bit counters (1.3.6.1.2.1.31.1.1.1.N). */
export const IFX_TABLE = "1.3.6.1.2.1.31.1.1.1";
export const IFX_COLUMNS = {
  name: `${IFX_TABLE}.1`,
  hcInOctets: `${IFX_TABLE}.6`,
  hcOutOctets: `${IFX_TABLE}.10`,
} as const;

const OPER_STATUS: Record<number, string> = {
  1: "up",
  2: "down",
  3: "testing",
  4: "unknown",
  5: "dormant",
  6: "notPresent",
  7: "lowerLayerDown",
};

/** Name an `ifOperStatus` code; unknown codes keep the number. */
export function operStatusName({ code }: { code: number | undefined }): string {
  if (code === undefined) return "unknown";
  return OPER_STATUS[code] ?? String(code);
}

/** `ifIndex` -> the varbind of one column, from a walk of that column. */
export function indexColumn({
  varbinds,
  column,
}: {
  varbinds: SnmpVarbindResult[];
  column: string;
}): Map<string, SnmpVarbindResult> {
  const byIndex = new Map<string, SnmpVarbindResult>();
  const prefix = `${column}.`;
  for (const varbind of varbinds) {
    if (varbind.oid.startsWith(prefix)) {
      byIndex.set(varbind.oid.slice(prefix.length), varbind);
    }
  }
  return byIndex;
}

/** A counter reading with enough precision for 64-bit counters. */
export interface CounterReading {
  value: bigint;
  /** Counter width in bits: 32 for Counter32, 64 for Counter64 (HC). */
  bits: 32 | 64;
}

export function toCounterReading({
  varbind,
}: {
  varbind: SnmpVarbindResult | undefined;
}): CounterReading | undefined {
  if (!varbind || varbind.valueType === "OctetString") return undefined;
  try {
    return {
      value: BigInt(varbind.valueString),
      bits: varbind.valueType === "Counter64" ? 64 : 32,
    };
  } catch {
    return undefined;
  }
}

/**
 * Counter delta between two readings, correcting ONE wrap-around (a counter
 * that wrapped twice in the sample window is not recoverable and is rare at
 * the sample lengths used here).
 */
export function counterDelta({
  previous,
  current,
}: {
  previous: CounterReading;
  current: CounterReading;
}): bigint {
  if (current.value >= previous.value) return current.value - previous.value;
  return (1n << BigInt(current.bits)) - previous.value + current.value;
}

/** Bits per second from an octet counter delta over `seconds`. */
export function bitsPerSecond({
  previous,
  current,
  seconds,
}: {
  previous: CounterReading;
  current: CounterReading;
  seconds: number;
}): number {
  if (seconds <= 0) return 0;
  return (Number(counterDelta({ previous, current })) * 8) / seconds;
}

/** Events per second from an error counter delta over `seconds`. */
export function perSecond({
  previous,
  current,
  seconds,
}: {
  previous: CounterReading;
  current: CounterReading;
  seconds: number;
}): number {
  if (seconds <= 0) return 0;
  return Number(counterDelta({ previous, current })) / seconds;
}

export interface InterfaceEntry {
  index: string;
  operStatus: string;
  operStatusCode?: number;
  inOctets?: string;
  outOctets?: string;
  inErrors?: string;
  outErrors?: string;
  inBitsPerSecond?: number;
  outBitsPerSecond?: number;
  errorsPerSecond?: number;
}

/** One counter column of all interfaces, and when it was read. */
export interface CounterColumn {
  rows: Map<string, SnmpVarbindResult>;
  /** Milliseconds on the monotonic clock, halfway through the walk. */
  readAt: number;
}

export interface InterfaceSnapshot {
  /** Interface name by ifIndex (ifName, else ifDescr, else the index). */
  names: Map<string, string>;
  operStatus: Map<string, SnmpVarbindResult>;
  inOctets: CounterColumn;
  outOctets: CounterColumn;
  inErrors: CounterColumn;
  outErrors: CounterColumn;
}

/** The counters of one octet direction: 64-bit when the device has them. */
export function pickOctets({
  hc,
  legacy,
}: {
  hc: CounterColumn;
  legacy: CounterColumn;
}): CounterColumn {
  return hc.rows.size > 0 ? hc : legacy;
}

/** Unique, readable keys: a duplicated name gets `#<ifIndex>` appended. */
export function uniqueNames({
  names,
}: {
  names: Map<string, string>;
}): Map<string, string> {
  const counts = new Map<string, number>();
  for (const name of names.values()) counts.set(name, (counts.get(name) ?? 0) + 1);
  const unique = new Map<string, string>();
  for (const [index, name] of names) {
    unique.set(index, (counts.get(name) ?? 0) > 1 ? `${name}#${index}` : name);
  }
  return unique;
}

/**
 * Assemble per-interface entries from a first snapshot and (optionally) a
 * second octet/error sample. Each rate is over the time between the two reads
 * of ITS column: the walks of a slow device take longer than the sample itself,
 * so one common duration would be wrong for every column.
 */
export function buildInterfaceEntries({
  first,
  second,
  only,
}: {
  first: InterfaceSnapshot;
  second?: InterfaceSnapshot;
  /** Interface names to keep (case-insensitive); empty/undefined keeps all. */
  only?: string[];
}): Record<string, InterfaceEntry> {
  const wanted = (only ?? []).map((name) => name.toLowerCase());
  const names = uniqueNames({ names: first.names });
  const entries: Record<string, InterfaceEntry> = {};

  for (const [index, name] of names) {
    if (wanted.length > 0 && !wanted.includes(name.toLowerCase())) continue;
    const status = first.operStatus.get(index);
    const entry: InterfaceEntry = {
      index,
      operStatus: operStatusName({ code: status?.value }),
      ...(status?.value === undefined ? {} : { operStatusCode: status.value }),
    };
    const inOctets = first.inOctets.rows.get(index);
    const outOctets = first.outOctets.rows.get(index);
    if (inOctets) entry.inOctets = inOctets.valueString;
    if (outOctets) entry.outOctets = outOctets.valueString;
    const inErrors = first.inErrors.rows.get(index);
    const outErrors = first.outErrors.rows.get(index);
    if (inErrors) entry.inErrors = inErrors.valueString;
    if (outErrors) entry.outErrors = outErrors.valueString;

    if (second) {
      const readings = (
        column: "inOctets" | "outOctets" | "inErrors" | "outErrors",
      ) => {
        const previous = toCounterReading({ varbind: first[column].rows.get(index) });
        const current = toCounterReading({ varbind: second[column].rows.get(index) });
        const seconds = (second[column].readAt - first[column].readAt) / 1000;
        return previous && current ? { previous, current, seconds } : undefined;
      };
      const inReadings = readings("inOctets");
      const outReadings = readings("outOctets");
      if (inReadings) entry.inBitsPerSecond = bitsPerSecond(inReadings);
      if (outReadings) entry.outBitsPerSecond = bitsPerSecond(outReadings);

      let errors: number | undefined;
      for (const column of ["inErrors", "outErrors"] as const) {
        const errorReadings = readings(column);
        if (errorReadings) errors = (errors ?? 0) + perSecond(errorReadings);
      }
      if (errors !== undefined) entry.errorsPerSecond = errors;
    }
    entries[name] = entry;
  }
  return entries;
}

export interface InterfaceTotals {
  interfaceCount: number;
  upCount: number;
  downCount: number;
  totalInBitsPerSecond?: number;
  totalOutBitsPerSecond?: number;
  busiestInBitsPerSecond?: number;
  busiestOutBitsPerSecond?: number;
  errorsPerSecond?: number;
}

/** Roll the per-interface entries up into the assertable totals. */
export function totalInterfaces({
  entries,
}: {
  entries: Record<string, InterfaceEntry>;
}): InterfaceTotals {
  const list = Object.values(entries);
  const totals: InterfaceTotals = {
    interfaceCount: list.length,
    upCount: list.filter((entry) => entry.operStatus === "up").length,
    downCount: list.filter((entry) => entry.operStatus === "down").length,
  };
  const sum = (pick: (entry: InterfaceEntry) => number | undefined) => {
    const values = list.map((entry) => pick(entry)).filter((v): v is number => v !== undefined);
    return values.length === 0 ? undefined : values;
  };
  const inRates = sum((entry) => entry.inBitsPerSecond);
  const outRates = sum((entry) => entry.outBitsPerSecond);
  const errorRates = sum((entry) => entry.errorsPerSecond);
  if (inRates) {
    totals.totalInBitsPerSecond = inRates.reduce((a, b) => a + b, 0);
    totals.busiestInBitsPerSecond = Math.max(...inRates);
  }
  if (outRates) {
    totals.totalOutBitsPerSecond = outRates.reduce((a, b) => a + b, 0);
    totals.busiestOutBitsPerSecond = Math.max(...outRates);
  }
  if (errorRates) totals.errorsPerSecond = errorRates.reduce((a, b) => a + b, 0);
  return totals;
}
