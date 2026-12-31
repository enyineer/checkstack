/**
 * Satellite connection triggers registered with the Automation Platform.
 *
 * These three triggers are ENTITY-DRIVEN (reactive automation engine §10.6):
 * the `satellite-connection` entity's change deriver fires
 * `satellite.connected` / `.disconnected` / `.heartbeat_lost` via Stage-1
 * routing, so they no longer subscribe to a hook. A no-op `setup`
 * (`makeEntityDrivenTriggerSetup`) keeps them in the editor's trigger catalog
 * (and payload-introspectable) without re-introducing a hook — mirroring how
 * the incident / catalog / dependency / healthcheck domains kept their
 * registrations after migrating. The runtime `trigger.payload` matches these
 * schemas via the `satelliteChangeToPayload` mapper registered alongside the
 * deriver.
 */
import { z } from "zod";
import { defineEntityTrigger } from "@checkstack/automation-backend-api";
import { satelliteChangeToPayload, satelliteConnectionEntity } from "./entity";

// ─── Payload schemas ───────────────────────────────────────────────────
//
// The reactive `satellite-connection` entity state is `{ status, name, region,
// lastSeenAt, lastEvent }`. The entity-driven `trigger.payload` (see
// `satelliteChangeToPayload`) carries `satelliteId` (the entity id) + `name` /
// `region` / `status` / `lastSeenAt`. `lastSeenAt` is nullable (`null` after a
// clean disconnect / before the satellite was ever seen).
const satelliteConnectedPayloadSchema = z.object({
  satelliteId: z.string(),
  name: z.string(),
  region: z.string(),
  status: z.enum(["online", "offline"]),
  lastSeenAt: z.string().nullable(),
});

const satelliteDisconnectedPayloadSchema = z.object({
  satelliteId: z.string(),
  name: z.string(),
  region: z.string(),
  status: z.enum(["online", "offline"]),
  lastSeenAt: z.string().nullable(),
});

const satelliteHeartbeatLostPayloadSchema = z.object({
  satelliteId: z.string(),
  name: z.string(),
  region: z.string(),
  status: z.enum(["online", "offline"]),
  lastSeenAt: z.string().nullable(),
});

// ─── Triggers ──────────────────────────────────────────────────────────

export const satelliteConnectedTrigger = defineEntityTrigger({
  entity: satelliteConnectionEntity,
  id: "connected",
  label: "Satellite connected",
  description: "Fires when a satellite establishes a connection",
  category: "Satellites",
  icon: "SatelliteDish",
  payloadSchema: satelliteConnectedPayloadSchema,
  toPayload: satelliteChangeToPayload,
  contextKey: ({ payload: p }) => p.satelliteId,
  when: (changed) => changed.next?.lastEvent === "connected",
});

export const satelliteDisconnectedTrigger = defineEntityTrigger({
  entity: satelliteConnectionEntity,
  id: "disconnected",
  label: "Satellite disconnected",
  description: "Fires when a satellite's connection is closed",
  category: "Satellites",
  icon: "SatelliteDish",
  payloadSchema: satelliteDisconnectedPayloadSchema,
  toPayload: satelliteChangeToPayload,
  contextKey: ({ payload: p }) => p.satelliteId,
  when: (changed) => changed.next?.lastEvent === "disconnected",
});

export const satelliteHeartbeatLostTrigger = defineEntityTrigger({
  entity: satelliteConnectionEntity,
  id: "heartbeat_lost",
  label: "Satellite heartbeat lost",
  description:
    "Fires when a satellite stops sending heartbeats, or stays disconnected, past its offline threshold",
  category: "Satellites",
  icon: "SatelliteDish",
  payloadSchema: satelliteHeartbeatLostPayloadSchema,
  toPayload: satelliteChangeToPayload,
  contextKey: ({ payload: p }) => p.satelliteId,
  when: (changed) => changed.next?.lastEvent === "heartbeat_lost",
});

/**
 * The triggers the `satellite-connection` entity fires, in declaration order.
 * The new state's `lastEvent` names the lifecycle edge that produced the change,
 * so each trigger matches exactly one edge (a socket drop stays distinct from
 * the heartbeat-lost offline edge). A tombstone fires none: satellite deletion
 * has its own `satellite.removed` hook.
 */
export const satelliteTriggers = [
  satelliteConnectedTrigger,
  satelliteDisconnectedTrigger,
  satelliteHeartbeatLostTrigger,
];
