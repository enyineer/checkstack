import { defineTransportPlugin, type TransportClient } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * A single SNMP GET operation: which OID to read from the already-connected
 * session. The host / port / credentials are baked into the session by the
 * strategy's `createClient`, so a request only carries the operation itself
 * (mirrors the Redis `RedisCommand` shape).
 */
export interface SnmpGetRequest {
  operation?: "get";
  /** Object identifier to read, e.g. `1.3.6.1.2.1.1.3.0` (sysUpTime). */
  oid: string;
}

/** Read several OIDs in as few requests as the agent allows. */
export interface SnmpGetManyRequest {
  operation: "getMany";
  oids: string[];
}

/** Walk a subtree. Stops (and reports `truncated`) after `maxEntries` rows. */
export interface SnmpWalkRequest {
  operation: "walk";
  oid: string;
  maxEntries: number;
}

export type SnmpRequest = SnmpGetRequest | SnmpGetManyRequest | SnmpWalkRequest;

/** One OID of a multi-OID read or a walk, normalized and assertable. */
export interface SnmpVarbindResult {
  oid: string;
  /** SNMP type name or exception sentinel (`noSuchInstance`, ...). */
  valueType: string;
  value?: number;
  valueString: string;
}

/**
 * Result of an SNMP GET.
 *
 * The SNMP agent RESPONDING is a completed probe - even when it answers with a
 * numeric value that is "out of range", a string, or an exception varbind
 * (`noSuchObject` / `noSuchInstance` / `endOfMibView`). All of those are
 * assertable metrics, NOT transport failures. `error` is reserved for the probe
 * failing to complete (socket unreachable, timeout, v3 auth handshake failure).
 */
export interface SnmpResult {
  /**
   * The numeric value of the varbind when it is representable as a JS number
   * (Integer / Counter / Gauge / TimeTicks, and a best-effort conversion of
   * Counter64). Absent for string / exception values.
   */
  value?: number;
  /**
   * Lossless string rendering of the returned value. Present for every
   * completed response (numeric, string, IP, OID, or exception sentinel), so a
   * Counter64 that exceeds JS safe-integer range is still asserted exactly.
   */
  valueString?: string;
  /**
   * The SNMP type name of the varbind (e.g. `Integer`, `Counter64`,
   * `OctetString`) or the exception sentinel (`noSuchObject`,
   * `noSuchInstance`, `endOfMibView`). `"error"` on a transport failure.
   */
  valueType: string;
  /** Round-trip time of the GET in milliseconds. */
  responseTimeMs: number;
  /** `getMany` and `walk`: every returned OID, in agent order. */
  varbinds?: SnmpVarbindResult[];
  /** `walk`: the subtree had more rows than `maxEntries`. */
  truncated?: boolean;
  /** Set ONLY when the probe could not complete (transport failure). */
  error?: string;
}

/**
 * SNMP transport client for collector execution.
 */
export type SnmpTransportClient = TransportClient<SnmpRequest, SnmpResult>;

/**
 * The SNMP strategy plugin, typed by its transport client. Collectors list
 * it in `supportedPlugins`; the strategy declares it as its `transport`.
 */
export const snmpTransportPlugin = defineTransportPlugin<SnmpTransportClient>({
  pluginMetadata,
});
