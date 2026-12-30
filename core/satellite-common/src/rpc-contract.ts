import { z } from "zod";
import { createClientDefinition, proc, ResourceIdSchema } from "@checkstack/common";
import { satelliteAccess } from "./access";
import { projectCreatedSatelliteForModel } from "./ai-projections";
import { pluginMetadata } from "./plugin-metadata";
import { emitsSignal } from "@checkstack/signal-common";
import { SATELLITE_CONFIG_CHANGED } from "./signals";
import {
  SatelliteWithStatusSchema,
  SatelliteStrategyReadinessMapSchema,
  CreateSatelliteSchema,
  OfflineThresholdMsSchema,
  SatelliteNameSchema,
  SatelliteRegionSchema,
  SatelliteTagsSchema,
} from "./schemas";

const SatelliteImageTagSchema = z
  .string()
  .describe(
    "Tag of the satellite container image that fits this server: its release version, or `latest` for a build that has none.",
  );

/**
 * RPC contract for satellite management.
 * Consumed by satellite-frontend for the management UI.
 */
export const satelliteContract = {
  /** List all satellites with computed online/offline status */
  listSatellites: proc({
    ai: {
      label: "List satellites",
      effect: "read",
      description:
        "List satellites (remote probe agents) with region, tags and computed online or offline status.",
    },
    userType: "authenticated",
    access: [satelliteAccess.satellite.read],
  }).output(
    z.object({ satellites: z.array(SatelliteWithStatusSchema) }),
  ),

  /**
   * Label + explainer of the capability ids satellite agents advertise, as
   * described by the plugins that serve them. An advertised id absent here is
   * shown as its raw id.
   */
  listCapabilityDescriptions: proc({
    ai: {
      label: "List extra features of satellites",
      effect: "read",
      description:
        "List the extra features a satellite can have, as plugins describe them (id, label, explainer).",
    },
    userType: "authenticated",
    access: [satelliteAccess.satellite.read],
  }).output(
    z.object({
      capabilities: z.array(
        z.object({
          id: z.string(),
          label: z.string(),
          description: z.string(),
        }),
      ),
    }),
  ),

  /** Get a single satellite by ID */
  getSatellite: proc({
    ai: {
      label: "Get satellite",
      effect: "read",
      description:
        "Get one satellite with its online status. Find ids with {{tool:satellite.listSatellites}}.",
    },
    userType: "authenticated",
    access: [satelliteAccess.satellite.read],
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(SatelliteWithStatusSchema.nullable()),

  /**
   * Create a new satellite.
   * Returns the satellite record AND the plaintext token (shown once).
   * The clientId is the satellite's UUID (satellite.id).
   */
  createSatellite: proc({
    ai: {
      label: "Create satellite",
      effect: "mutate",
      description:
        "Create a satellite, a remote location that runs health checks. The connection token is redacted from the result; the operator replaces it in the UI and copies the new one. Find existing satellites with {{tool:satellite.listSatellites}}.",
      projectResult: projectCreatedSatelliteForModel,
    },
    emits: emitsSignal({
      signal: SATELLITE_CONFIG_CHANGED,
      payload: ({ output }: { input: unknown; output: { satellite: { id: string } } }) => ({
        satelliteId: output.satellite.id,
      }),
    }),
    userType: "authenticated",
    access: [satelliteAccess.satellite.manage],
  })
    .input(CreateSatelliteSchema)
    .output(
      z.object({
        satellite: SatelliteWithStatusSchema,
        /** Plaintext token, shown once, never stored */
        token: z.string(),
        imageTag: SatelliteImageTagSchema,
      }),
    ),

  /** Delete a satellite by ID */
  deleteSatellite: proc({
    ai: {
      label: "Delete satellite",
      effect: "destructive",
      names: {
        id: { noun: "satellite", read: { procedure: "listSatellites", items: "satellites" } },
      },
      description:
        "Delete a satellite. Health checks assigned to it stop running from that location. Find ids with {{tool:satellite.listSatellites}}.",
    },
    userType: "authenticated",
    access: [satelliteAccess.satellite.manage],
    gitops: { kind: "Satellite", idParam: "id" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.void()),

  /**
   * Update a satellite's metadata. Token is unaffected — use
   * `rotateSatelliteToken` to issue a new token.
   */
  updateSatellite: proc({
    ai: {
      label: "Update satellite",
      effect: "mutate",
      names: {
        id: { noun: "satellite", read: { procedure: "listSatellites", items: "satellites" } },
      },
      description:
        "Update a satellite's name, region, tags or offline tolerance. The token is unaffected. Find ids with {{tool:satellite.listSatellites}}.",
    },
    emits: emitsSignal({
      signal: SATELLITE_CONFIG_CHANGED,
      payload: ({ output }: { input: unknown; output: { id: string } }) => ({
        satelliteId: output.id,
      }),
    }),
    userType: "authenticated",
    access: [satelliteAccess.satellite.manage],
    gitops: { kind: "Satellite", idParam: "id" },
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        id: ResourceIdSchema,
        name: SatelliteNameSchema.optional(),
        region: SatelliteRegionSchema.optional(),
        tags: SatelliteTagsSchema.optional(),
        /**
         * Offline tolerance override. `null` clears it, returning this
         * satellite to the platform default - distinct from omitting the field,
         * which leaves the current value untouched.
         */
        offlineThresholdMs: OfflineThresholdMsSchema.nullable().optional(),
      }),
    )
    .output(SatelliteWithStatusSchema),

  /**
   * Rotate (reset) a satellite's token. Returns the new plaintext token,
   * shown once. The previous token is invalidated immediately.
   */
  rotateSatelliteToken: proc({
    docs: {
      summary: "Issue a new token for a satellite and invalidate the old one",
      sideEffects: [
        "Replaces the satellite's token; the previous token stops working immediately and the satellite must reconnect with the new one.",
      ],
      notes: [
        "The new token is returned once in plaintext and cannot be read again.",
      ],
      idempotent: false,
    },
    ai: {
      exclude:
        "Returns a newly issued plaintext satellite token (shown once) and invalidates the old one; this is credential material and is done in the UI.",
    },
    operationType: "mutation",
    emits: emitsSignal({
      signal: SATELLITE_CONFIG_CHANGED,
      payload: ({ output }: { input: unknown; output: { satellite: { id: string } } }) => ({
        satelliteId: output.satellite.id,
      }),
    }),
    userType: "authenticated",
    access: [satelliteAccess.satellite.manage],
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(
      z.object({
        satellite: SatelliteWithStatusSchema,
        token: z.string(),
        imageTag: SatelliteImageTagSchema,
      }),
    ),

  /**
   * Get the list of online satellite IDs.
   * Used internally by healthcheck-backend for stale source exclusion
   * during health state evaluation.
   */
  getOnlineSatelliteIds: proc({
    docs: {
      summary: "List the ids of satellites currently connected (service only)",
      description: "Backend-to-backend read of live connection state across pods.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  }).output(z.object({ satelliteIds: z.array(z.string()) })),

  /**
   * Which of the given satellites report they cannot run a strategy, read from
   * the durable per-satellite readiness (Postgres, so every pod answers the
   * same). Used by healthcheck-backend to refuse assigning a check to a
   * satellite that cannot run it.
   */
  getSatelliteStrategyReadiness: proc({
    docs: {
      summary: "Read what each given satellite reports it can run (service only)",
      description:
        "Backend-to-backend read of the per-strategy readiness satellites report on connect and heartbeat.",
    },
    operationType: "query",
    userType: "service",
    access: [],
  })
    .input(z.object({ satelliteIds: z.array(z.string().max(100)).max(1000) }))
    .output(
      z.object({
        satellites: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            strategyReadiness: SatelliteStrategyReadinessMapSchema,
          }),
        ),
      }),
    ),
};

// Export client definition for type-safe forPlugin usage
// Use: const client = rpcApi.forPlugin(SatelliteApi);
export const SatelliteApi = createClientDefinition({ plugin: pluginMetadata, contract: satelliteContract });
