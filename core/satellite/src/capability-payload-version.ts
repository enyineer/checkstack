/**
 * The payload version the agent stamps on what it sends for a capability kind
 * (`telemetry_batch`, `capability_status`, `capability_secret_request`), and the
 * newest `capability_config` payload version it applies.
 *
 * Core and agent deploy independently, so every capability payload carries the
 * version of ITS shape (separate from the protocol version): the core handler
 * refuses a version newer than it understands and migrates an older one. Every
 * kind is at version 1 today; bump a kind here, in step with its core handler's
 * `payloadVersion`, when its payload shape changes, and keep reading the older
 * shapes until no deployed agent sends them.
 */
const PAYLOAD_VERSIONS: Readonly<Record<string, number>> = {};

/** The payload version this agent speaks for `kind` (1 when it has never changed). */
export function capabilityPayloadVersion({ kind }: { kind: string }): number {
  return PAYLOAD_VERSIONS[kind] ?? 1;
}
