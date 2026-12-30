import { and, asc, count, eq, gt, inArray, lt, ne, or, sql, type SQL } from "drizzle-orm";
import type { SafeDatabase, ScopedTransaction } from "@checkstack/backend-api";
import {
  type PolicyAlertFilter, NATIVE_SCHEDULE_PROVIDER_ID, participantsWithout } from "@checkstack/oncall-common";
import type {
  AttachmentDefinition,
  LayerDefinition,
  OverrideDefinition,
  PolicyDefinition,
  AttachmentTargetKind,
  CreateEscalationPolicyInput,
  CreateScheduleInput,
  EscalationPolicy,
  Layer,
  LayerInput,
  Schedule,
  ScheduleOverride,
  ScheduleSummary,
  UpdateEscalationPolicyInput,
  UpdateScheduleInput,
  RotationUnit,
  Attachment,
} from "@checkstack/oncall-common";
import * as schema from "./schema";

type Db = SafeDatabase<typeof schema>;

/** The transaction an on-call write runs in. */
export type OncallTransaction = ScopedTransaction<typeof schema>;

/**
 * Runs INSIDE the write's transaction, after the write statements and as the
 * last thing in it. The caller records its `core.resource.*` outbox event
 * through `tx`, so the event commits or rolls back with the write. It runs
 * only when the write changed something (a missing target or a no-op write
 * does not call it).
 */
export type OncallWriteHook<R> = (input: {
  tx: OncallTransaction;
  result: R;
}) => Promise<void>;

const newId = (): string => crypto.randomUUID();

/** The schedule (and optional policy) an attachment linked a target to. */
export interface AttachmentLink {
  scheduleId: string;
  policyId: string | null;
}

/** A rotation a deleted person was part of. */
export interface ChangedRotation {
  scheduleId: string;
  scheduleName: string;
  layerName: string;
  /** Nobody is left in it, so it covers nothing anymore. */
  empty: boolean;
}

/** A policy that lost a target, with the steps (1-based) that alert nobody now. */
export interface ChangedPolicy {
  policyId: string;
  policyName: string;
  emptySteps: number[];
}

/** What the removal of a user or a team left behind, for the people who manage it. */
export interface RemovalResult {
  scheduleIds: string[];
  policyIds: string[];
  rotations: ChangedRotation[];
  policies: ChangedPolicy[];
}

/** A schedule's native definition: everything resolution needs. */
export interface NativeScheduleData {
  scheduleId: string;
  timeZone: string;
  layers: LayerDefinition[];
  overrides: OverrideDefinition[];
}

function scheduleFromRow(row: typeof schema.schedules.$inferSelect): Schedule {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    timeZone: row.timeZone,
    providerId: row.providerId,
    providerConfigRef: row.providerConfigRef,
    externalScheduleId: row.externalScheduleId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function overrideFromRow(
  row: typeof schema.scheduleOverrides.$inferSelect,
): ScheduleOverride {
  return {
    id: row.id,
    scheduleId: row.scheduleId,
    userId: row.userId,
    start: row.startsAt,
    end: row.endsAt,
    createdAt: row.createdAt,
  };
}

function attachmentFromRow(
  row: typeof schema.attachments.$inferSelect,
): Attachment {
  return {
    id: row.id,
    targetKind: row.targetKind as AttachmentTargetKind,
    targetId: row.targetId,
    scheduleId: row.scheduleId,
    policyId: row.policyId,
    hasServiceSecret: row.externalServiceSecret !== null,
    externalPriority: row.externalPriority,
    externalEscalationTarget: row.externalEscalationTarget,
    createdAt: row.createdAt,
  };
}

/**
 * Durable reads and writes of the on-call plugin. Everything lives in
 * Postgres; nothing here is pod-local, so every pod answers the same.
 */
export class OncallService {
  constructor(private readonly db: Db) {}

  // ===========================================================================
  // Schedules
  // ===========================================================================

  /** Schedules matching the caller's read scope (a SQL predicate), with layer counts. */
  async listSchedules({
    scope,
  }: {
    scope: SQL | undefined;
  }): Promise<ScheduleSummary[]> {
    const rows = await this.db
      .select({
        schedule: schema.schedules,
        layerCount: sql<number>`count(${schema.scheduleLayers.id})::int`,
      })
      .from(schema.schedules)
      .leftJoin(
        schema.scheduleLayers,
        eq(schema.scheduleLayers.scheduleId, schema.schedules.id),
      )
      .where(scope)
      .groupBy(schema.schedules.id)
      .orderBy(asc(schema.schedules.name), asc(schema.schedules.id));
    return rows.map((row) => ({
      ...scheduleFromRow(row.schedule),
      layerCount: row.layerCount,
    }));
  }

  /** Every native schedule (id and name), for the native provider's listing. */
  async listAllSchedules(): Promise<Array<{ id: string; name: string }>> {
    return this.db
      .select({ id: schema.schedules.id, name: schema.schedules.name })
      .from(schema.schedules)
      .where(eq(schema.schedules.providerId, NATIVE_SCHEDULE_PROVIDER_ID))
      .orderBy(asc(schema.schedules.name));
  }

  /** Every schedule that lives in an external provider. */
  async listExternalSchedules(): Promise<Schedule[]> {
    const rows = await this.db
      .select()
      .from(schema.schedules)
      .where(ne(schema.schedules.providerId, NATIVE_SCHEDULE_PROVIDER_ID));
    return rows.map((row) => scheduleFromRow(row));
  }

  async getScheduleRow({ id }: { id: string }): Promise<Schedule | undefined> {
    const [row] = await this.db
      .select()
      .from(schema.schedules)
      .where(eq(schema.schedules.id, id));
    return row ? scheduleFromRow(row) : undefined;
  }

  async listSchedulesByIds({ ids }: { ids: string[] }): Promise<Schedule[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select()
      .from(schema.schedules)
      .where(inArray(schema.schedules.id, ids));
    return rows.map((row) => scheduleFromRow(row));
  }

  /** Layers (priority order) of one schedule, with their participants. */
  async listLayers({ scheduleId }: { scheduleId: string }): Promise<Layer[]> {
    const layers = await this.loadLayersFor({ scheduleIds: [scheduleId] });
    return layers.map((layer) => ({ ...layer, scheduleId }));
  }

  /** Overrides of one schedule that have not ended before `since`. */
  async listOverrides({
    scheduleId,
    since,
  }: {
    scheduleId: string;
    since: Date;
  }): Promise<ScheduleOverride[]> {
    const rows = await this.db
      .select()
      .from(schema.scheduleOverrides)
      .where(
        and(
          eq(schema.scheduleOverrides.scheduleId, scheduleId),
          gt(schema.scheduleOverrides.endsAt, since),
        ),
      )
      .orderBy(asc(schema.scheduleOverrides.startsAt));
    return rows.map((row) => ({
      id: row.id,
      scheduleId: row.scheduleId,
      userId: row.userId,
      start: row.startsAt,
      end: row.endsAt,
      createdAt: row.createdAt,
    }));
  }

  /** Native definitions of many schedules, loaded with a fixed number of queries. */
  async loadNativeData({
    schedules,
    from,
    to,
  }: {
    schedules: Array<{ id: string; timeZone: string }>;
    from: Date;
    to: Date;
  }): Promise<Map<string, NativeScheduleData>> {
    const ids = schedules.map((s) => s.id);
    const result = new Map<string, NativeScheduleData>();
    for (const s of schedules) {
      result.set(s.id, {
        scheduleId: s.id,
        timeZone: s.timeZone,
        layers: [],
        overrides: [],
      });
    }
    if (ids.length === 0) return result;
    const [layers, overrideRows] = await Promise.all([
      this.loadLayersFor({ scheduleIds: ids }),
      this.db
        .select()
        .from(schema.scheduleOverrides)
        .where(
          and(
            inArray(schema.scheduleOverrides.scheduleId, ids),
            gt(schema.scheduleOverrides.endsAt, from),
            // Through the column, so the time is sent as UTC whatever the
            // time zone of the server is.
            lt(schema.scheduleOverrides.startsAt, to),
          ),
        ),
    ]);
    for (const layer of layers) {
      result.get(layer.scheduleId)?.layers.push(layer);
    }
    for (const row of overrideRows) {
      result.get(row.scheduleId)?.overrides.push({
        id: row.id,
        userId: row.userId,
        start: row.startsAt,
        end: row.endsAt,
        createdAt: row.createdAt,
      });
    }
    return result;
  }

  private async loadLayersFor({
    scheduleIds,
  }: {
    scheduleIds: string[];
  }): Promise<Array<LayerDefinition & { scheduleId: string }>> {
    if (scheduleIds.length === 0) return [];
    const layerRows = await this.db
      .select()
      .from(schema.scheduleLayers)
      .where(inArray(schema.scheduleLayers.scheduleId, scheduleIds))
      .orderBy(
        asc(schema.scheduleLayers.scheduleId),
        asc(schema.scheduleLayers.position),
      );
    if (layerRows.length === 0) return [];
    const participantRows = await this.db
      .select()
      .from(schema.layerParticipants)
      .where(
        inArray(
          schema.layerParticipants.layerId,
          layerRows.map((l) => l.id),
        ),
      )
      .orderBy(
        asc(schema.layerParticipants.layerId),
        asc(schema.layerParticipants.position),
      );
    const byLayer = new Map<string, string[]>();
    for (const p of participantRows) {
      const list = byLayer.get(p.layerId) ?? [];
      list.push(p.userId);
      byLayer.set(p.layerId, list);
    }
    return layerRows.map((row) => ({
      id: row.id,
      scheduleId: row.scheduleId,
      position: row.position,
      name: row.name,
      startDate: row.startDate,
      handoffTime: row.handoffTime,
      rotationLength: row.rotationLength,
      rotationUnit: row.rotationUnit as RotationUnit,
      simultaneous: row.simultaneous,
      participants: byLayer.get(row.id) ?? [],
      restrictions: row.restrictions,
    }));
  }

  async createSchedule({
    input,
    onWritten,
  }: {
    input: CreateScheduleInput & { layers?: LayerInput[] };
    onWritten?: OncallWriteHook<{ id: string }>;
  }): Promise<{ id: string }> {
    const id = newId();
    await this.db.transaction(async (tx) => {
      await tx.insert(schema.schedules).values({
        id,
        name: input.name,
        description: input.description ?? null,
        timeZone: input.timeZone,
        providerId: input.providerId ?? NATIVE_SCHEDULE_PROVIDER_ID,
        providerConfigRef: input.providerConfigRef ?? null,
        externalScheduleId: input.externalScheduleId ?? null,
      });
      await this.insertLayers({
        tx,
        scheduleId: id,
        layers: input.layers ?? [],
      });
      await onWritten?.({ tx, result: { id } });
    });
    return { id };
  }

  async updateSchedule({
    input,
    onWritten,
  }: {
    input: UpdateScheduleInput;
    onWritten?: OncallWriteHook<{ id: string }>;
  }): Promise<{ id: string } | undefined> {
    return this.db.transaction(async (tx) => {
      const patch: Partial<typeof schema.schedules.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (input.name !== undefined) patch.name = input.name;
      if (input.description !== undefined)
        patch.description = input.description;
      if (input.timeZone !== undefined) patch.timeZone = input.timeZone;
      if (input.providerId !== undefined) patch.providerId = input.providerId;
      if (input.providerConfigRef !== undefined) {
        patch.providerConfigRef = input.providerConfigRef;
      }
      if (input.externalScheduleId !== undefined) {
        patch.externalScheduleId = input.externalScheduleId;
      }
      const [row] = await tx
        .update(schema.schedules)
        .set(patch)
        .where(eq(schema.schedules.id, input.id))
        .returning({ id: schema.schedules.id });
      if (!row) return;
      if (input.layers) {
        await tx
          .delete(schema.scheduleLayers)
          .where(eq(schema.scheduleLayers.scheduleId, input.id));
        await this.insertLayers({
          tx,
          scheduleId: input.id,
          layers: input.layers,
        });
      }
      await onWritten?.({ tx, result: { id: row.id } });
      return { id: row.id };
    });
  }

  private async insertLayers({
    tx,
    scheduleId,
    layers,
  }: {
    tx: Pick<Db, "insert">;
    scheduleId: string;
    layers: LayerInput[];
  }): Promise<void> {
    for (const [position, layer] of layers.entries()) {
      const layerId = newId();
      await tx.insert(schema.scheduleLayers).values({
        id: layerId,
        scheduleId,
        position,
        name: layer.name,
        startDate: layer.startDate,
        handoffTime: layer.handoffTime,
        rotationLength: layer.rotationLength,
        rotationUnit: layer.rotationUnit,
        simultaneous: layer.simultaneous,
        restrictions: layer.restrictions,
      });
      if (layer.participants.length > 0) {
        await tx.insert(schema.layerParticipants).values(
          layer.participants.map((userId, index) => ({
            layerId,
            position: index,
            userId,
          })),
        );
      }
    }
  }

  /**
   * Deletes the schedule; layers, overrides and attachments cascade. Also
   * returns the policies whose levels named it (their levels changed), so the
   * caller can announce them as updated.
   */
  async deleteScheduleDetailed({
    id,
    onWritten,
  }: {
    id: string;
    /** Runs in the transaction when the schedule existed and was deleted. */
    onWritten?: OncallWriteHook<{ affectedPolicyIds: string[] }>;
  }): Promise<{ deleted: boolean; affectedPolicyIds: string[] }> {
    return this.db.transaction(async (tx) => {
      // Escalation levels that named this schedule would otherwise dangle.
      const affectedPolicyIds = await this.deleteLevelTargets({
        tx,
        where: and(
          eq(schema.escalationLevelTargets.kind, "schedule"),
          eq(schema.escalationLevelTargets.targetId, id),
        ),
      });
      const rows = await tx
        .delete(schema.schedules)
        .where(eq(schema.schedules.id, id))
        .returning({ id: schema.schedules.id });
      const deleted = rows.length > 0;
      const reported = deleted ? affectedPolicyIds : [];
      if (deleted) {
        await onWritten?.({ tx, result: { affectedPolicyIds: reported } });
      }
      return { deleted, affectedPolicyIds: reported };
    });
  }

  /** Deletes the schedule; see {@link deleteScheduleDetailed}. */
  async deleteSchedule({ id }: { id: string }): Promise<boolean> {
    const { deleted } = await this.deleteScheduleDetailed({ id });
    return deleted;
  }

  /** Delete level targets matching `where`; the ids of the policies they belonged to. */
  private async deleteLevelTargets({
    tx,
    where,
  }: {
    tx: Pick<Db, "delete">;
    where: SQL | undefined;
  }): Promise<string[]> {
    const rows = await tx
      .delete(schema.escalationLevelTargets)
      .where(where)
      .returning({ levelId: schema.escalationLevelTargets.levelId });
    return this.policyIdsOfLevels({ levelIds: rows.map((r) => r.levelId) });
  }

  private async policyIdsOfLevels({
    levelIds,
  }: {
    levelIds: string[];
  }): Promise<string[]> {
    if (levelIds.length === 0) return [];
    const rows = await this.db
      .selectDistinct({ id: schema.escalationLevels.policyId })
      .from(schema.escalationLevels)
      .where(inArray(schema.escalationLevels.id, levelIds));
    return rows.map((r) => r.id);
  }

  async addOverride({
    scheduleId,
    userId,
    start,
    end,
    onWritten,
  }: {
    scheduleId: string;
    userId: string;
    start: Date;
    end: Date;
    onWritten?: OncallWriteHook<ScheduleOverride>;
  }): Promise<ScheduleOverride> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(schema.scheduleOverrides)
        .values({ id: newId(), scheduleId, userId, startsAt: start, endsAt: end })
        .returning();
      if (!row) throw new Error("Failed to create the override");
      const override = overrideFromRow(row);
      await onWritten?.({ tx, result: override });
      return override;
    });
  }

  async removeOverride({
    scheduleId,
    overrideId,
    onWritten,
  }: {
    scheduleId: string;
    overrideId: string;
    /** Runs in the transaction when an override was actually removed. */
    onWritten?: OncallWriteHook<{ overrideId: string }>;
  }): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const rows = await tx
        .delete(schema.scheduleOverrides)
        .where(
          and(
            eq(schema.scheduleOverrides.id, overrideId),
            eq(schema.scheduleOverrides.scheduleId, scheduleId),
          ),
        )
        .returning({ id: schema.scheduleOverrides.id });
      if (rows.length === 0) return false;
      await onWritten?.({ tx, result: { overrideId } });
      return true;
    });
  }

  /**
   * Native schedules the user could be on call on: a layer participant, or an
   * override that has not ended before `since`. Indexed on the user id.
   */
  async listNativeScheduleIdsOfUser({
    userId,
    since,
  }: {
    userId: string;
    since: Date;
  }): Promise<string[]> {
    const [fromLayers, fromOverrides] = await Promise.all([
      this.db
        .selectDistinct({ id: schema.scheduleLayers.scheduleId })
        .from(schema.layerParticipants)
        .innerJoin(
          schema.scheduleLayers,
          eq(schema.scheduleLayers.id, schema.layerParticipants.layerId),
        )
        .where(eq(schema.layerParticipants.userId, userId)),
      this.db
        .selectDistinct({ id: schema.scheduleOverrides.scheduleId })
        .from(schema.scheduleOverrides)
        .where(
          and(
            eq(schema.scheduleOverrides.userId, userId),
            gt(schema.scheduleOverrides.endsAt, since),
          ),
        ),
    ]);
    return [...new Set([...fromLayers, ...fromOverrides].map((r) => r.id))];
  }

  /** A deleted user leaves no layer slot, override or escalation target behind. */
  async removeUserEverywhere({
    userId,
    at = new Date(),
    onWritten,
  }: {
    userId: string;
    /** Whoever is on call at this moment keeps the shift. */
    at?: Date;
    /** Runs in the transaction, after the deletes (even when nothing matched: ids are then empty). */
    onWritten?: OncallWriteHook<RemovalResult>;
  }): Promise<RemovalResult> {
    return this.db.transaction(async (tx) => {
      const rotations = await this.removeParticipant({ tx, userId, at });
      const overrideRows = await tx
        .delete(schema.scheduleOverrides)
        .where(eq(schema.scheduleOverrides.userId, userId))
        .returning({ scheduleId: schema.scheduleOverrides.scheduleId });
      const policyIds = await this.deleteLevelTargets({
        tx,
        where: and(
          eq(schema.escalationLevelTargets.kind, "user"),
          eq(schema.escalationLevelTargets.targetId, userId),
        ),
      });
      const result = {
        scheduleIds: [
          ...new Set([
            ...rotations.map((r) => r.scheduleId),
            ...overrideRows.map((r) => r.scheduleId),
          ]),
        ],
        policyIds,
        rotations,
        policies: await this.changedPolicies({ tx, policyIds }),
      };
      await onWritten?.({ tx, result });
      return result;
    });
  }

  /** Take a person out of every rotation without moving anybody's running shift. */
  private async removeParticipant({
    tx,
    userId,
    at,
  }: {
    tx: OncallTransaction;
    userId: string;
    at: Date;
  }): Promise<ChangedRotation[]> {
    const layers = await tx
      .selectDistinct({
        layer: schema.scheduleLayers,
        scheduleName: schema.schedules.name,
        timeZone: schema.schedules.timeZone,
      })
      .from(schema.scheduleLayers)
      .innerJoin(
        schema.schedules,
        eq(schema.schedules.id, schema.scheduleLayers.scheduleId),
      )
      .innerJoin(
        schema.layerParticipants,
        eq(schema.layerParticipants.layerId, schema.scheduleLayers.id),
      )
      .where(eq(schema.layerParticipants.userId, userId));
    const changed: ChangedRotation[] = [];
    for (const { layer, scheduleName, timeZone } of layers) {
      const rows = await tx
        .select({ userId: schema.layerParticipants.userId })
        .from(schema.layerParticipants)
        .where(eq(schema.layerParticipants.layerId, layer.id))
        .orderBy(asc(schema.layerParticipants.position));
      const participants = participantsWithout({
        layer: {
          ...layer,
          rotationUnit: layer.rotationUnit as RotationUnit,
          participants: rows.map((row) => row.userId),
        },
        timeZone,
        userId,
        at,
      });
      await tx
        .delete(schema.layerParticipants)
        .where(eq(schema.layerParticipants.layerId, layer.id));
      if (participants.length > 0) {
        await tx.insert(schema.layerParticipants).values(
          participants.map((id, position) => ({
            layerId: layer.id,
            position,
            userId: id,
          })),
        );
      }
      changed.push({
        scheduleId: layer.scheduleId,
        scheduleName,
        layerName: layer.name,
        empty: participants.length === 0,
      });
    }
    return changed;
  }

  private async changedPolicies({
    tx,
    policyIds,
  }: {
    tx: OncallTransaction;
    policyIds: string[];
  }): Promise<ChangedPolicy[]> {
    if (policyIds.length === 0) return [];
    const levels = await tx
      .select({
        policyId: schema.escalationPolicies.id,
        policyName: schema.escalationPolicies.name,
        position: schema.escalationLevels.position,
        targets: count(schema.escalationLevelTargets.id),
      })
      .from(schema.escalationPolicies)
      .innerJoin(
        schema.escalationLevels,
        eq(schema.escalationLevels.policyId, schema.escalationPolicies.id),
      )
      .leftJoin(
        schema.escalationLevelTargets,
        eq(schema.escalationLevelTargets.levelId, schema.escalationLevels.id),
      )
      .where(inArray(schema.escalationPolicies.id, policyIds))
      .groupBy(
        schema.escalationPolicies.id,
        schema.escalationPolicies.name,
        schema.escalationLevels.position,
      )
      .orderBy(
        asc(schema.escalationPolicies.name),
        asc(schema.escalationLevels.position),
      );
    const byPolicy = new Map<string, ChangedPolicy>();
    for (const level of levels) {
      const policy = byPolicy.get(level.policyId) ?? {
        policyId: level.policyId,
        policyName: level.policyName,
        emptySteps: [],
      };
      byPolicy.set(level.policyId, policy);
      if (level.targets === 0) policy.emptySteps.push(level.position + 1);
    }
    return [...byPolicy.values()];
  }

  /** The teams that escalation policies alert, whether they still exist or not. */
  async policyTeamIds(): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ id: schema.escalationLevelTargets.targetId })
      .from(schema.escalationLevelTargets)
      .where(eq(schema.escalationLevelTargets.kind, "team"));
    return rows.map((row) => row.id);
  }

  /**
   * A deleted team is on no escalation step anymore. Its attachments are
   * separate, see {@link removeAttachmentsOfTarget}.
   */
  async removeTeamFromPolicies({
    teamId,
    onWritten,
  }: {
    teamId: string;
    /** Runs in the transaction when a policy named the team. */
    onWritten?: OncallWriteHook<RemovalResult>;
  }): Promise<RemovalResult> {
    return this.db.transaction(async (tx) => {
      const policyIds = await this.deleteLevelTargets({
        tx,
        where: and(
          eq(schema.escalationLevelTargets.kind, "team"),
          eq(schema.escalationLevelTargets.targetId, teamId),
        ),
      });
      const result = {
        scheduleIds: [],
        policyIds,
        rotations: [],
        policies: await this.changedPolicies({ tx, policyIds }),
      };
      if (policyIds.length > 0) await onWritten?.({ tx, result });
      return result;
    });
  }

  // ===========================================================================
  // Policies
  // ===========================================================================

  async listPolicies({
    scope,
  }: {
    scope: SQL | undefined;
  }): Promise<EscalationPolicy[]> {
    const policies = await this.db
      .select()
      .from(schema.escalationPolicies)
      .where(scope)
      .orderBy(
        asc(schema.escalationPolicies.name),
        asc(schema.escalationPolicies.id),
      );
    return this.hydratePolicies({ rows: policies });
  }

  async getPolicy({
    id,
  }: {
    id: string;
  }): Promise<EscalationPolicy | undefined> {
    const rows = await this.db
      .select()
      .from(schema.escalationPolicies)
      .where(eq(schema.escalationPolicies.id, id));
    const [policy] = await this.hydratePolicies({ rows });
    return policy;
  }

  /** Names of policies (missing ids are omitted). */
  async policyNames({ ids }: { ids: string[] }): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.db
      .select({
        id: schema.escalationPolicies.id,
        name: schema.escalationPolicies.name,
      })
      .from(schema.escalationPolicies)
      .where(inArray(schema.escalationPolicies.id, ids));
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  /** Which problems each of these policies alerts for. */
  async policyAlertFilters({
    ids,
  }: {
    ids: string[];
  }): Promise<Map<string, PolicyAlertFilter>> {
    if (ids.length === 0) return new Map();
    const rows = await this.db
      .select({
        id: schema.escalationPolicies.id,
        minSeverity: schema.escalationPolicies.minSeverity,
        problemKindIds: schema.escalationPolicies.problemKindIds,
      })
      .from(schema.escalationPolicies)
      .where(inArray(schema.escalationPolicies.id, ids));
    return new Map(rows.map(({ id, ...filter }) => [id, filter]));
  }

  async getPolicyDefinition({
    id,
  }: {
    id: string;
  }): Promise<(PolicyDefinition & PolicyAlertFilter) | undefined> {
    const policy = await this.getPolicy({ id });
    return policy ? policyDefinition(policy) : undefined;
  }

  private async hydratePolicies({
    rows,
  }: {
    rows: Array<typeof schema.escalationPolicies.$inferSelect>;
  }): Promise<EscalationPolicy[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const levels = await this.db
      .select()
      .from(schema.escalationLevels)
      .where(inArray(schema.escalationLevels.policyId, ids))
      .orderBy(
        asc(schema.escalationLevels.policyId),
        asc(schema.escalationLevels.position),
      );
    const targets =
      levels.length === 0
        ? []
        : await this.db
            .select()
            .from(schema.escalationLevelTargets)
            .where(
              inArray(
                schema.escalationLevelTargets.levelId,
                levels.map((l) => l.id),
              ),
            )
            .orderBy(asc(schema.escalationLevelTargets.id));
    const targetsByLevel = new Map<
      string,
      Array<{ kind: "schedule" | "user" | "team"; id: string }>
    >();
    for (const t of targets) {
      const list = targetsByLevel.get(t.levelId) ?? [];
      list.push({
        kind: t.kind as "schedule" | "user" | "team",
        id: t.targetId,
      });
      targetsByLevel.set(t.levelId, list);
    }
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      repeatCount: row.repeatCount,
      minSeverity: row.minSeverity,
      problemKindIds: row.problemKindIds,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      levels: levels
        .filter((l) => l.policyId === row.id)
        .map((l) => ({
          id: l.id,
          position: l.position,
          timeoutMinutes: l.timeoutMinutes,
          callFlowId: l.callFlowId,
          targets: targetsByLevel.get(l.id) ?? [],
        })),
    }));
  }

  async createPolicy({
    input,
    onWritten,
  }: {
    input: CreateEscalationPolicyInput;
    onWritten?: OncallWriteHook<{ id: string }>;
  }): Promise<{ id: string }> {
    const id = newId();
    await this.db.transaction(async (tx) => {
      await tx.insert(schema.escalationPolicies).values({
        id,
        name: input.name,
        description: input.description ?? null,
        repeatCount: input.repeatCount ?? 0,
        minSeverity: input.minSeverity ?? "info",
        problemKindIds: input.problemKindIds ?? null,
      });
      await this.insertLevels({ tx, policyId: id, levels: input.levels });
      await onWritten?.({ tx, result: { id } });
    });
    return { id };
  }

  async updatePolicy({
    input,
    onWritten,
  }: {
    input: UpdateEscalationPolicyInput;
    onWritten?: OncallWriteHook<{ id: string }>;
  }): Promise<{ id: string } | undefined> {
    return this.db.transaction(async (tx) => {
      const patch: Partial<typeof schema.escalationPolicies.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (input.name !== undefined) patch.name = input.name;
      if (input.description !== undefined)
        patch.description = input.description;
      if (input.repeatCount !== undefined)
        patch.repeatCount = input.repeatCount;
      if (input.minSeverity !== undefined)
        patch.minSeverity = input.minSeverity;
      if (input.problemKindIds !== undefined)
        patch.problemKindIds = input.problemKindIds;
      const [row] = await tx
        .update(schema.escalationPolicies)
        .set(patch)
        .where(eq(schema.escalationPolicies.id, input.id))
        .returning({ id: schema.escalationPolicies.id });
      if (!row) return;
      if (input.levels) {
        await tx
          .delete(schema.escalationLevels)
          .where(eq(schema.escalationLevels.policyId, input.id));
        await this.insertLevels({
          tx,
          policyId: input.id,
          levels: input.levels,
        });
      }
      await onWritten?.({ tx, result: { id: row.id } });
      return { id: row.id };
    });
  }

  private async insertLevels({
    tx,
    policyId,
    levels,
  }: {
    tx: Pick<Db, "insert">;
    policyId: string;
    levels: NonNullable<CreateEscalationPolicyInput["levels"]>;
  }): Promise<void> {
    for (const [position, level] of levels.entries()) {
      const levelId = newId();
      await tx.insert(schema.escalationLevels).values({
        id: levelId,
        policyId,
        position,
        timeoutMinutes: level.timeoutMinutes,
        callFlowId: level.callFlowId ?? null,
      });
      await tx.insert(schema.escalationLevelTargets).values(
        level.targets.map((target) => ({
          id: newId(),
          levelId,
          kind: target.kind,
          targetId: target.id,
        })),
      );
    }
  }

  async deletePolicy({
    id,
    onWritten,
  }: {
    id: string;
    /** Runs in the transaction when the policy existed and was deleted. */
    onWritten?: OncallWriteHook<{ id: string }>;
  }): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const rows = await tx
        .delete(schema.escalationPolicies)
        .where(eq(schema.escalationPolicies.id, id))
        .returning({ id: schema.escalationPolicies.id });
      if (rows.length === 0) return false;
      await onWritten?.({ tx, result: { id } });
      return true;
    });
  }

  // ===========================================================================
  // Attachments
  // ===========================================================================

  async listAttachmentsForSchedule({
    scheduleId,
  }: {
    scheduleId: string;
  }): Promise<Attachment[]> {
    const rows = await this.db
      .select()
      .from(schema.attachments)
      .where(eq(schema.attachments.scheduleId, scheduleId))
      .orderBy(
        asc(schema.attachments.targetKind),
        asc(schema.attachments.targetId),
      );
    return rows.map((row) => attachmentFromRow(row));
  }

  /** Attachments on any of these targets (one query). */
  async listAttachmentsForTargets({
    targets,
  }: {
    targets: Array<{ kind: AttachmentTargetKind; id: string }>;
  }): Promise<AttachmentDefinition[]> {
    if (targets.length === 0) return [];
    const rows = await this.db
      .select()
      .from(schema.attachments)
      .where(
        or(
          ...targets.map((t) =>
            and(
              eq(schema.attachments.targetKind, t.kind),
              eq(schema.attachments.targetId, t.id),
            ),
          ),
        ),
      );
    return rows.map((row) => attachmentDefinition(row));
  }

  /** The attachments that use an escalation policy. */
  async listAttachmentsForPolicy({
    policyId,
  }: {
    policyId: string;
  }): Promise<AttachmentDefinition[]> {
    const rows = await this.db
      .select()
      .from(schema.attachments)
      .where(eq(schema.attachments.policyId, policyId));
    return rows.map((row) => attachmentDefinition(row));
  }

  /** Every attachment (used to find the systems a person is on call for). */
  async listAllAttachments(): Promise<AttachmentDefinition[]> {
    const rows = await this.db.select().from(schema.attachments);
    return rows.map((row) => attachmentDefinition(row));
  }

  /**
   * Replace the attachment of one target. Throws `ScheduleMissingError` when
   * the schedule (or policy) does not exist.
   */
  async setAttachment({
    targetKind,
    targetId,
    scheduleId,
    policyId,
    externalServiceSecret,
    externalPriority,
    externalEscalationTarget,
    onWritten,
  }: {
    targetKind: AttachmentTargetKind;
    targetId: string;
    scheduleId: string;
    /** Like the hand-off fields: `undefined` keeps the stored value, `null` clears it. */
    policyId?: string | null;
    /** Runs in the transaction, after the upsert (record the outbox event here). */
    onWritten?: OncallWriteHook<Attachment & { replaced?: AttachmentLink }>;
    /** Name of the secret holding the external service key (hand-off). */
    externalServiceSecret?: string | null;
    /** Provider-specific priority the hand-off alert is raised with. */
    externalPriority?: string | null;
    /** Provider-specific escalation target the hand-off alert is routed to. */
    externalEscalationTarget?: string | null;
  }): Promise<Attachment & { replaced?: AttachmentLink }> {
    return this.db.transaction(async (tx) => {
      const [schedule] = await tx
        .select({ id: schema.schedules.id })
        .from(schema.schedules)
        .where(eq(schema.schedules.id, scheduleId));
      if (!schedule) throw new AttachmentReferenceError("schedule");
      if (policyId) {
        const [policy] = await tx
          .select({ id: schema.escalationPolicies.id })
          .from(schema.escalationPolicies)
          .where(eq(schema.escalationPolicies.id, policyId));
        if (!policy) throw new AttachmentReferenceError("policy");
      }
      const [previous] = await tx
        .select({
          scheduleId: schema.attachments.scheduleId,
          policyId: schema.attachments.policyId,
        })
        .from(schema.attachments)
        .where(
          and(
            eq(schema.attachments.targetKind, targetKind),
            eq(schema.attachments.targetId, targetId),
          ),
        );
      const [row] = await tx
        .insert(schema.attachments)
        .values({
          id: newId(),
          targetKind,
          targetId,
          scheduleId,
          policyId,
          externalServiceSecret,
          externalPriority,
          externalEscalationTarget,
        })
        .onConflictDoUpdate({
          target: [schema.attachments.targetKind, schema.attachments.targetId],
          set: {
            scheduleId,
            policyId,
            externalServiceSecret,
            externalPriority,
            externalEscalationTarget,
          },
        })
        .returning();
      if (!row) throw new Error("Failed to save the attachment");
      const result = {
        ...attachmentFromRow(row),
        ...(previous ? { replaced: previous } : {}),
      };
      await onWritten?.({ tx, result });
      return result;
    });
  }

  /**
   * Remove the attachment of a target; with `scheduleId`, only if it is that
   * schedule's. Returns the schedule and policy each removed attachment linked
   * (empty: nothing was removed).
   */
  async removeAttachment({
    targetKind,
    targetId,
    scheduleId,
    onWritten,
  }: {
    targetKind: AttachmentTargetKind;
    targetId: string;
    scheduleId?: string;
    /** Runs in the transaction when at least one attachment was removed. */
    onWritten?: OncallWriteHook<AttachmentLink[]>;
  }): Promise<AttachmentLink[]> {
    return this.db.transaction(async (tx) => {
      const removed = await tx
        .delete(schema.attachments)
        .where(
          and(
            eq(schema.attachments.targetKind, targetKind),
            eq(schema.attachments.targetId, targetId),
            scheduleId
              ? eq(schema.attachments.scheduleId, scheduleId)
              : undefined,
          ),
        )
        .returning({
          scheduleId: schema.attachments.scheduleId,
          policyId: schema.attachments.policyId,
        });
      if (removed.length > 0) await onWritten?.({ tx, result: removed });
      return removed;
    });
  }

  /** A deleted catalog system / group leaves no attachment behind. */
  /** The secret NAME of an attachment's external service key, if set. */
  async externalServiceSecretOf({
    attachmentId,
  }: {
    attachmentId: string;
  }): Promise<string | null> {
    const [row] = await this.db
      .select({ name: schema.attachments.externalServiceSecret })
      .from(schema.attachments)
      .where(eq(schema.attachments.id, attachmentId));
    return row?.name ?? null;
  }

  /** What the alert hand-off of an attachment is raised with (besides the service key). */
  async externalAlertSettingsOf({
    attachmentId,
  }: {
    attachmentId: string;
  }): Promise<{ priority: string | null; escalationTarget: string | null }> {
    const [row] = await this.db
      .select({
        priority: schema.attachments.externalPriority,
        escalationTarget: schema.attachments.externalEscalationTarget,
      })
      .from(schema.attachments)
      .where(eq(schema.attachments.id, attachmentId));
    return {
      priority: row?.priority ?? null,
      escalationTarget: row?.escalationTarget ?? null,
    };
  }

  /** The secret NAME currently stored on a target's attachment, if any. */
  async externalServiceSecretOfTarget({
    targetKind,
    targetId,
  }: {
    targetKind: AttachmentTargetKind;
    targetId: string;
  }): Promise<string | null> {
    const [row] = await this.db
      .select({ name: schema.attachments.externalServiceSecret })
      .from(schema.attachments)
      .where(
        and(
          eq(schema.attachments.targetKind, targetKind),
          eq(schema.attachments.targetId, targetId),
        ),
      );
    return row?.name ?? null;
  }

  async removeAttachmentsOfTarget({
    targetKind,
    targetId,
    onWritten,
  }: {
    targetKind: AttachmentTargetKind;
    targetId: string;
    onWritten?: OncallWriteHook<AttachmentLink[]>;
  }): Promise<AttachmentLink[]> {
    return this.removeAttachment({ targetKind, targetId, onWritten });
  }
}

/** The schedule or policy an attachment points at does not exist. */
export class AttachmentReferenceError extends Error {
  constructor(public readonly reference: "schedule" | "policy") {
    super(`The ${reference} does not exist`);
  }
}

function attachmentDefinition(
  row: typeof schema.attachments.$inferSelect,
): AttachmentDefinition {
  return {
    id: row.id,
    targetKind: row.targetKind as AttachmentTargetKind,
    targetId: row.targetId,
    scheduleId: row.scheduleId,
    policyId: row.policyId,
  };
}

/** The resolution view of a stored policy. */
export function policyDefinition(
  policy: EscalationPolicy,
): PolicyDefinition & PolicyAlertFilter {
  return {
    minSeverity: policy.minSeverity,
    problemKindIds: policy.problemKindIds,
    id: policy.id,
    name: policy.name,
    repeatCount: policy.repeatCount,
    levels: policy.levels.map((level) => ({
      id: level.id,
      position: level.position,
      timeoutMinutes: level.timeoutMinutes,
      callFlowId: level.callFlowId,
      targets: level.targets,
    })),
  };
}
