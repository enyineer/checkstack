import { Versioned } from "@checkstack/common";
import { z } from "zod";
import { defineProblemKind } from "@checkstack/problems-common";
import { pluginMetadata } from "./plugin-metadata";
import { satelliteAccess } from "./access";

/**
 * "Satellite offline": a satellite stopped sending heartbeats, so every check
 * it runs silently stops producing results. Opens on the heartbeat-lost edge,
 * recovers when it reconnects. Satellites belong to no system and no
 * environment; only satellite readers (admins) see it, and they receive it
 * without a follow (`gate-rule-holders`).
 */
export const satelliteOfflineProblem = defineProblemKind({
  plugin: pluginMetadata,
  localId: "offline",
  label: "Satellite offline",
  description: "A satellite stopped sending heartbeats, so the checks it runs are not running.",
  icon: "SatelliteDish",
  key: new Versioned({ version: 1, schema: z.object({ satelliteId: z.string() }) }),
  evidence: new Versioned({ version: 1, schema: z.object({
    satelliteName: z.string(),
    region: z.string(),
    /** The last heartbeat the core received (ISO), null when it never sent one. */
    lastHeartbeatAt: z.string().nullable(),
  }) }),
  gate: { by: "rule", rule: satelliteAccess.satellite.read },
  gateId: (key) => key.satelliteId,
  recovery: { defaultMs: 2 * 60_000 },
  defaultFollowers: "gate-rule-holders",
});
