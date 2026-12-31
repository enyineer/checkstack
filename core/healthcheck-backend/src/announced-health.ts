import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { SystemHealthStatusSchema } from "@checkstack/healthcheck-common";
import { parseHealthEntityId } from "@checkstack/healthcheck-backend-api";
import { HealthEntityStateSchema, type HealthEntityState } from "./health-entity";
import { statusVectorChanged } from "./status-fingerprint";
import { healthCheckAnnouncedStates } from "./schema";
import { readSystemEnvironments } from "./system-environments";
import * as schema from "./schema";

type Db = SafeDatabase<typeof schema>;

/**
 * What the consumers of a `health` change event were last told, plus the
 * per-check verdicts the frontend signals and the status cache compare.
 * See {@link healthCheckAnnouncedStates}.
 */
const AnnouncedHealthSchema = HealthEntityStateSchema.extend({
  checkStatuses: z.array(
    z.object({
      configurationId: z.string(),
      status: SystemHealthStatusSchema,
      sliceCount: z.number(),
      failingSliceCount: z.number(),
    }),
  ),
});
export type AnnouncedHealth = z.infer<typeof AnnouncedHealthSchema>;

/** The computed health an announcement is made from. */
export type AnnounceableHealth = Pick<AnnouncedHealth, "status" | "checkStatuses">;

/**
 * The reactive `health` entity view of a computed health: the worst status,
 * the number of healthy checks and the number of active checks.
 */
export function toHealthEntityView(state: AnnounceableHealth): HealthEntityState {
  return {
    status: state.status,
    healthyChecks: state.checkStatuses.filter((check) => check.status === "healthy").length,
    totalChecks: state.checkStatuses.length,
  };
}

function toAnnounced(state: AnnounceableHealth): AnnouncedHealth {
  return {
    ...toHealthEntityView(state),
    checkStatuses: state.checkStatuses.map(
      ({ configurationId, status, sliceCount, failingSliceCount }) => ({
        configurationId,
        status,
        sliceCount,
        failingSliceCount,
      }),
    ),
  };
}

/** The announced states of these entities; an entity never announced is absent. */
async function readAnnouncedHealth({
  db,
  entityIds,
}: {
  db: Db;
  entityIds: string[];
}): Promise<Map<string, AnnouncedHealth>> {
  const rows = await db
    .select({
      entityId: healthCheckAnnouncedStates.entityId,
      state: healthCheckAnnouncedStates.state,
    })
    .from(healthCheckAnnouncedStates)
    .where(inArray(healthCheckAnnouncedStates.entityId, entityIds));
  const announced = new Map<string, AnnouncedHealth>();
  for (const row of rows) {
    const parsed = AnnouncedHealthSchema.safeParse(row.state);
    if (parsed.success) announced.set(row.entityId, parsed.data);
  }
  return announced;
}

/**
 * The environments the system has left whose consumers still hold a status of
 * them. No run there will ever correct it, so somebody has to tell them. Empty
 * while the system's environments are not known.
 */
export async function findLeftAnnouncedEnvironments({
  db,
  systemId,
}: {
  db: Db;
  systemId: string;
}): Promise<string[]> {
  const known = await readSystemEnvironments({ db, systemIds: [systemId] });
  const current = known.get(systemId);
  if (!current) return [];
  const rows = await db
    .select({
      entityId: healthCheckAnnouncedStates.entityId,
      state: healthCheckAnnouncedStates.state,
    })
    .from(healthCheckAnnouncedStates)
    .where(eq(healthCheckAnnouncedStates.systemId, systemId));
  return rows.flatMap(({ entityId, state }) => {
    const { environmentId } = parseHealthEntityId(entityId);
    if (environmentId === null || current.includes(environmentId)) return [];
    const announced = AnnouncedHealthSchema.safeParse(state);
    return announced.success && announced.data.status !== "unknown" ? [environmentId] : [];
  });
}

async function storeAnnounced({
  db,
  entityId,
  state,
  onlyIfMissing = false,
}: {
  db: Db;
  entityId: string;
  state: AnnouncedHealth;
  onlyIfMissing?: boolean;
}): Promise<void> {
  const insert = db.insert(healthCheckAnnouncedStates).values({
    entityId,
    systemId: parseHealthEntityId(entityId).systemId,
    state,
  });
  await (onlyIfMissing
    ? insert.onConflictDoNothing()
    : insert.onConflictDoUpdate({
        target: healthCheckAnnouncedStates.entityId,
        set: { state, announcedAt: new Date() },
      }));
}

/**
 * One announcement of one health entity: `previous` is what its consumers were
 * last told, `sent` remembers what they are told now. Both run inside the
 * entity's lock (see `writeHealthEntity`).
 */
export interface HealthAnnouncement {
  /** `undefined`: never announced, so the state computed before the write counts. */
  previous: () => Promise<HealthEntityState | undefined>;
  sent: () => Promise<void>;
  /** What `previous` found, with the per-check verdicts. */
  lastAnnounced: () => AnnouncedHealth | undefined;
}

export function createHealthAnnouncement({
  db,
  entityId,
  next,
  seed,
  logger,
}: {
  db: Db;
  entityId: string;
  /** The state after the write. */
  next: () => AnnounceableHealth;
  /**
   * A second entity the write leads to (the system of an environment run). It
   * is recomputed later, when its state from before this write can no longer
   * be computed, so that state is remembered here when nothing was announced
   * for it yet.
   */
  seed?: { entityId: string; compute: () => Promise<AnnounceableHealth> };
  logger: Logger;
}): HealthAnnouncement {
  let found: AnnouncedHealth | undefined;
  return {
    previous: async () => {
      const announced = await readAnnouncedHealth({
        db,
        entityIds: seed ? [entityId, seed.entityId] : [entityId],
      });
      found = announced.get(entityId);
      if (seed && !announced.has(seed.entityId)) {
        try {
          await storeAnnounced({
            db,
            entityId: seed.entityId,
            state: toAnnounced(await seed.compute()),
            onlyIfMissing: true,
          });
        } catch (error) {
          // Costs at most the first change event of a new system.
          logger.warn(`Could not remember the health of ${seed.entityId}`, error);
        }
      }
      if (!found) return;
      const { status, healthyChecks, totalChecks } = found;
      return { status, healthyChecks, totalChecks };
    },
    sent: async () => {
      const state = toAnnounced(next());
      if (found && !statusVectorChanged(found, state)) return;
      await storeAnnounced({ db, entityId, state });
    },
    lastAnnounced: () => found,
  };
}
