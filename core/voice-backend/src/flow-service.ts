import { and, eq, ilike, inArray, isNull, ne, sql } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import {
  containsPattern,
  notFound,
  readScopeSql,
  type SafeDatabase,
  type ScopedTransaction,
} from "@checkstack/backend-api";
import type { ReadScope } from "@checkstack/common";
import {
  normalizeFlowGraph,
  validateFlowGraph,
  type FlowNodeRegistry,
} from "@checkstack/voice-backend-api";
import {
  FALLBACK_LOCALE,
  type CallFlowSummary,
  type FlowGraph,
  type FlowLanguage,
  type CreateCallFlowInput,
  type StoredCallFlow,
  type UpdateCallFlowInput,
} from "@checkstack/voice-common";
import { callFlows, type CallFlowRow } from "./schema";
import type * as schema from "./schema";
import { chooseFlow, type ChosenFlow } from "./flow-choice";

type Db = SafeDatabase<typeof schema>;

/** The transaction a flow write runs in (see {@link FlowWrittenHook}). */
export type FlowTransaction = ScopedTransaction<typeof schema>;

/**
 * Runs INSIDE the write's transaction, after the write statements, as the last
 * thing in it: the caller records its `core.resource.*` outbox event through
 * `tx`, so the event commits or rolls back with the flow write.
 */
export type FlowWrittenHook = (input: {
  tx: FlowTransaction;
  flow: StoredCallFlow;
  demotedIds: string[];
}) => Promise<void>;

function scopeOf({ row }: { row: CallFlowRow }): StoredCallFlow["scope"] {
  return row.teamId === null
    ? { kind: "global" }
    : { kind: "team", teamId: row.teamId };
}

export function toStoredFlow({ row }: { row: CallFlowRow }): StoredCallFlow {
  return {
    id: row.id,
    name: row.name,
    scope: scopeOf({ row }),
    isDefault: row.isDefault,
    language: row.language,
    graph: row.graph,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Reject a flow that fails validation against the installed node types, with
 * every error in the message. Returns the graph as it is stored: every node's
 * configuration migrated to its node type's current version, validated and
 * defaulted.
 */
export async function assertValidGraph({
  graph,
  nodes,
  language = FALLBACK_LOCALE,
}: {
  graph: FlowGraph;
  nodes: FlowNodeRegistry;
  language?: FlowLanguage;
}): Promise<FlowGraph> {
  const result = await validateFlowGraph({ graph, nodes, language });
  if (!result.valid) {
    throw new ORPCError("BAD_REQUEST", {
      message: `The call flow is not valid: ${result.errors.map((e) => e.message).join("; ")}`,
    });
  }
  return normalizeFlowGraph({ graph, nodes });
}

const sameScope = ({ teamId }: { teamId: string | null }) =>
  teamId === null ? isNull(callFlows.teamId) : eq(callFlows.teamId, teamId);

/** A written flow plus the flows it displaced as their scope's default. */
export interface FlowWriteResult {
  flow: StoredCallFlow;
  demotedIds: string[];
}

export class FlowService {
  constructor(
    private readonly db: Db,
    private readonly nodes: FlowNodeRegistry,
  ) {}

  async list({ scope }: { scope: ReadScope }): Promise<CallFlowSummary[]> {
    const rows = await this.db
      .select()
      .from(callFlows)
      .where(readScopeSql({ scope, column: callFlows.id }))
      .orderBy(callFlows.name);
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      scope: scopeOf({ row }),
      isDefault: row.isDefault,
      language: row.language,
      nodeCount: row.graph.nodes.length,
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async get({ id }: { id: string }): Promise<StoredCallFlow> {
    const [row] = await this.db
      .select()
      .from(callFlows)
      .where(eq(callFlows.id, id));
    if (!row) throw notFound({ what: "Call flow" });
    // The editor works on the node types' current configuration: an older stored node is migrated on read.
    const stored = toStoredFlow({ row });
    return {
      ...stored,
      graph: await normalizeFlowGraph({
        graph: stored.graph,
        nodes: this.nodes,
      }),
    };
  }

  async create({
    input,
  }: {
    input: CreateCallFlowInput;
  }): Promise<StoredCallFlow> {
    const { flow } = await this.createDetailed({ input });
    return flow;
  }

  /**
   * Create a flow. Also returns the ids of the flows it displaced as their
   * scope's default (they changed too), so the caller can announce them.
   */
  async createDetailed({
    input,
    onWritten,
  }: {
    input: CreateCallFlowInput;
    /** Runs in the write's transaction, after the write (record the outbox event here). */
    onWritten?: FlowWrittenHook;
  }): Promise<FlowWriteResult> {
    const language = input.language ?? FALLBACK_LOCALE;
    const graph = await assertValidGraph({
      graph: input.graph,
      nodes: this.nodes,
      language,
    });
    const teamId = input.teamId ?? null;
    const demotedIds: string[] = [];
    const row = await this.db.transaction(async (tx) => {
      // The first flow of a scope is its default, so a scope never has none
      // once it has a flow.
      const [existingDefault] = await tx
        .select({ id: callFlows.id })
        .from(callFlows)
        .where(and(sameScope({ teamId }), eq(callFlows.isDefault, true)));
      const makeDefault = input.isDefault === true || !existingDefault;
      if (makeDefault && existingDefault) {
        const demoted = await tx
          .update(callFlows)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(and(sameScope({ teamId }), eq(callFlows.isDefault, true)))
          .returning({ id: callFlows.id });
        demotedIds.push(...demoted.map((d) => d.id));
      }
      const [created] = await tx
        .insert(callFlows)
        .values({
          name: input.name,
          teamId,
          isDefault: makeDefault,
          language,
          graph,
        })
        .returning();
      if (!created)
        throw new ORPCError("INTERNAL_SERVER_ERROR", {
          message: "Failed to create the flow",
        });
      const flow = toStoredFlow({ row: created });
      await onWritten?.({ tx, flow, demotedIds });
      return created;
    });
    return { flow: toStoredFlow({ row }), demotedIds };
  }

  async update({
    input,
  }: {
    input: UpdateCallFlowInput;
  }): Promise<StoredCallFlow> {
    const { flow } = await this.updateDetailed({ input });
    return flow;
  }

  /** Update a flow; see {@link createDetailed} for `demotedIds`. */
  async updateDetailed({
    input,
    onWritten,
  }: {
    input: UpdateCallFlowInput;
    /** Runs in the write's transaction, after the write (record the outbox event here). */
    onWritten?: FlowWrittenHook;
  }): Promise<FlowWriteResult> {
    const demotedIds: string[] = [];
    const row = await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(callFlows)
        .where(eq(callFlows.id, input.id))
        .for("update");
      if (!current) throw notFound({ what: "Call flow" });
      // The texts must exist in the flow's language, after this change.
      const language = input.language ?? current.language;
      const graph =
        input.graph === undefined && language === current.language
          ? undefined
          : await assertValidGraph({
              graph: input.graph ?? current.graph,
              nodes: this.nodes,
              language,
            });
      if (input.isDefault === false && current.isDefault) {
        throw new ORPCError("PRECONDITION_FAILED", {
          message:
            "This is the default flow. Make another flow the default instead.",
        });
      }
      if (input.isDefault === true && !current.isDefault) {
        const demoted = await tx
          .update(callFlows)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(
            and(
              sameScope({ teamId: current.teamId }),
              eq(callFlows.isDefault, true),
              ne(callFlows.id, current.id),
            ),
          )
          .returning({ id: callFlows.id });
        demotedIds.push(...demoted.map((d) => d.id));
      }
      const [updated] = await tx
        .update(callFlows)
        .set({
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(graph === undefined ? {} : { graph }),
          language,
          ...(input.isDefault === undefined
            ? {}
            : { isDefault: input.isDefault }),
          updatedAt: new Date(),
        })
        .where(eq(callFlows.id, current.id))
        .returning();
      if (!updated) throw notFound({ what: "Call flow" });
      await onWritten?.({ tx, flow: toStoredFlow({ row: updated }), demotedIds });
      return updated;
    });
    return { flow: toStoredFlow({ row }), demotedIds };
  }

  async remove({
    id,
    onRemoved,
  }: {
    id: string;
    /** Runs in the delete's transaction, after the delete (record the outbox event here). */
    onRemoved?: (input: { tx: FlowTransaction }) => Promise<void>;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(callFlows)
        .where(eq(callFlows.id, id))
        .for("update");
      if (!row) throw notFound({ what: "Call flow" });
      // A team's default may go: its calls then use the default for everyone.
      if (row.isDefault && !row.teamId) {
        throw new ORPCError("PRECONDITION_FAILED", {
          message:
            "This is the default flow. Make another flow the default before deleting it.",
        });
      }
      await tx.delete(callFlows).where(eq(callFlows.id, id));
      await onRemoved?.({ tx });
    });
  }

  /** Delete every flow of deleted teams, their defaults included. */
  async removeOfTeams({
    teamIds,
    onRemoved,
  }: {
    teamIds: string[];
    /** Runs in the delete's transaction, with the ids that were deleted. */
    onRemoved?: (input: { tx: FlowTransaction; ids: string[] }) => Promise<void>;
  }): Promise<string[]> {
    if (teamIds.length === 0) return [];
    return this.db.transaction(async (tx) => {
      const removed = await tx
        .delete(callFlows)
        .where(inArray(callFlows.teamId, teamIds))
        .returning({ id: callFlows.id });
      const ids = removed.map((row) => row.id);
      if (ids.length > 0) await onRemoved?.({ tx, ids });
      return ids;
    });
  }

  /** The flow a call runs: requested, team default, global default, built-in. */
  async resolve({
    requestedFlowId,
    teamId,
  }: {
    requestedFlowId?: string;
    teamId?: string;
  }): Promise<ChosenFlow> {
    const rows = await this.db
      .select()
      .from(callFlows)
      .where(
        sql`${callFlows.isDefault} = true or ${callFlows.id} = ${requestedFlowId ?? ""}`,
      );
    return chooseFlow({
      flows: rows.map((row) => ({
        id: row.id,
        teamId: row.teamId,
        isDefault: row.isDefault,
        language: row.language,
        graph: row.graph,
      })),
      requestedFlowId,
      teamId,
    });
  }

  /** Resource-resolver helpers (team grant names, search). */
  async namesOf({ ids }: { ids: string[] }): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.db
      .select({ id: callFlows.id, name: callFlows.name })
      .from(callFlows)
      .where(inArray(callFlows.id, ids));
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  async search({
    query,
    limit,
  }: {
    query: string;
    limit: number;
  }): Promise<Array<{ id: string; name: string }>> {
    const rows = await this.db
      .select({ id: callFlows.id, name: callFlows.name })
      .from(callFlows)
      .where(ilike(callFlows.name, containsPattern(query)))
      .limit(limit);
    return rows;
  }
}
