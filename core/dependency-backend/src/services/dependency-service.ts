import { eq, or, and, inArray, sql } from "drizzle-orm";
import type { SafeDatabase, ScopedQueryRunner } from "@checkstack/backend-api";
import { withScopedTransaction } from "@checkstack/backend-api";
import * as schema from "../schema";
import {
  dependencies,
  dependencyHealthCheckRules,
  nodePositions,
} from "../schema";
import type {
  Dependency,
  CreateDependencyInput,
  UpdateDependencyInput,
  NodePosition,
  ImpactType,
} from "@checkstack/dependency-common";

type Db = SafeDatabase<typeof schema>;

/**
 * A db handle usable both standalone (the scoped db) and inside a batching
 * `withScopedTransaction` (the `tx`). Helpers that a wrapped write threads its
 * `tx` through (`detectCycle`, `getDependencyById`) accept this.
 */
type Runner = ScopedQueryRunner<typeof schema>;

function generateId(): string {
  return crypto.randomUUID();
}

export class DependencyService {
  /**
   * @param onLinksChanged called after every COMMITTED change to an edge's
   *   systems (create, delete, a system's edges removed) so the team-access
   *   inheritance edge drops what it derived from them. A failure is swallowed:
   *   the cached derivative still expires on its TTL.
   */
  constructor(
    private db: Db,
    private readonly options: { onLinksChanged?: () => Promise<void> } = {},
  ) {}

  /**
   * Run `run` in ONE database transaction with a twin of this service bound to
   * it, so a caller can perform the write AND record an outbox hook
   * (`emitResourceLifecycle({ tx })`) atomically: the event commits or rolls
   * back with the write. The twin's "links changed" announcement is held back
   * and sent only AFTER the transaction commits (a rollback sends none).
   */
  async inTransaction<T>({
    run,
  }: {
    run: (args: {
      tx: Parameters<Parameters<Db["transaction"]>[0]>[0];
      store: DependencyService;
    }) => Promise<T>;
  }): Promise<T> {
    let linksChanged = false;
    const result = await this.db.transaction(async (tx) =>
      run({
        tx,
        store: new DependencyService(tx as unknown as Db, {
          onLinksChanged: async () => {
            linksChanged = true;
          },
        }),
      }),
    );
    if (linksChanged) await this.announceLinksChanged();
    return result;
  }

  private async announceLinksChanged(): Promise<void> {
    try {
      await this.options.onLinksChanged?.();
    } catch {
      // Never fail a committed write over a cache-invalidation hiccup.
    }
  }

  /**
   * The two systems each edge connects (`[source, target]`), in ONE set-based
   * query: the `parentsOf` half of the team-access inheritance edge. An edge
   * inherits through BOTH, so changing it needs a role on both.
   */
  async listSystemIdsByDependency(
    dependencyIds: string[],
  ): Promise<Map<string, string[]>> {
    const byDependency = new Map<string, string[]>();
    if (dependencyIds.length === 0) return byDependency;
    const rows = await this.db
      .select({
        id: dependencies.id,
        sourceSystemId: dependencies.sourceSystemId,
        targetSystemId: dependencies.targetSystemId,
      })
      .from(dependencies)
      .where(inArray(dependencies.id, [...new Set(dependencyIds)]));
    for (const row of rows) {
      byDependency.set(row.id, [row.sourceSystemId, row.targetSystemId]);
    }
    return byDependency;
  }

  /**
   * The edges touching each system, as source OR target (one set-based query):
   * the `childrenOf` half of the inheritance edge. Systems with no edge are
   * absent from the map.
   */
  async listDependencyIdsBySystems(
    systemIds: string[],
  ): Promise<Map<string, string[]>> {
    const bySystem = new Map<string, string[]>();
    if (systemIds.length === 0) return bySystem;
    const wanted = [...new Set(systemIds)];
    const rows = await this.db
      .select({
        id: dependencies.id,
        sourceSystemId: dependencies.sourceSystemId,
        targetSystemId: dependencies.targetSystemId,
      })
      .from(dependencies)
      .where(
        or(
          inArray(dependencies.sourceSystemId, wanted),
          inArray(dependencies.targetSystemId, wanted),
        ),
      );
    const wantedSet = new Set(wanted);
    const push = (systemId: string, id: string) => {
      if (!wantedSet.has(systemId)) return;
      const list = bySystem.get(systemId);
      if (list) list.push(id);
      else bySystem.set(systemId, [id]);
    };
    for (const row of rows) {
      push(row.sourceSystemId, row.id);
      if (row.targetSystemId !== row.sourceSystemId) {
        push(row.targetSystemId, row.id);
      }
    }
    return bySystem;
  }

  /**
   * Get all dependencies for a system in the specified direction.
   */
  async getDependencies({
    systemId,
    direction = "both",
  }: {
    systemId: string;
    direction?: "upstream" | "downstream" | "both";
  }): Promise<Dependency[]> {
    let condition;
    if (direction === "upstream") {
      condition = eq(dependencies.sourceSystemId, systemId);
    } else if (direction === "downstream") {
      condition = eq(dependencies.targetSystemId, systemId);
    } else {
      condition = or(
        eq(dependencies.sourceSystemId, systemId),
        eq(dependencies.targetSystemId, systemId),
      );
    }

    const rows = await this.db.select().from(dependencies).where(condition);
    return this.enrichWithRules(rows);
  }

  /**
   * Get all dependencies in the system (for the canvas).
   */
  async getAllDependencies(): Promise<Dependency[]> {
    const rows = await this.db.select().from(dependencies);
    return this.enrichWithRules(rows);
  }

  /**
   * Create a new dependency with cycle detection.
   * Throws if the dependency would create a circular chain.
   *
   * `id` may be supplied by the caller so the reactive `dependency-edge`
   * entity can be keyed on a known id BEFORE the insert runs (the create's
   * `prev` snapshot must read the not-yet-existing row as absent — see
   * §10.5). When omitted, a fresh id is generated. The id is server-owned
   * either way.
   */
  async createDependency(
    input: CreateDependencyInput,
    id: string = generateId(),
  ): Promise<Dependency> {
    // Batched: the duplicate check, cycle-detection traversal, edge insert,
    // rule inserts, and the reload all run under one SET LOCAL search_path.
    // The per-rule insert loop collapses into a single multi-row insert.
    const created = await withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        // One writer of the graph at a time, on every pod, until the commit:
        // two edges that are fine alone can form a cycle together.
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext('dependency'), hashtext('graph'))`,
        );

        // Check for duplicate edge
        const [existing] = await tx
          .select()
          .from(dependencies)
          .where(
            and(
              eq(dependencies.sourceSystemId, input.sourceSystemId),
              eq(dependencies.targetSystemId, input.targetSystemId),
            ),
          );

        if (existing) {
          throw new Error("A dependency between these two systems already exists", {
            cause: {
              sourceSystemId: input.sourceSystemId,
              targetSystemId: input.targetSystemId,
            },
          });
        }

        // Cycle detection: check if adding this edge would create a cycle
        const cyclePath = await this.detectCycle(
          {
            sourceSystemId: input.sourceSystemId,
            targetSystemId: input.targetSystemId,
          },
          tx,
        );

        if (cyclePath) {
          throw new Error(
            `Cannot create dependency: would form a circular chain: ${cyclePath.join(" → ")}`,
          );
        }

        await tx.insert(dependencies).values({
          id,
          sourceSystemId: input.sourceSystemId,
          targetSystemId: input.targetSystemId,
          impactType: input.impactType,
          transitive: input.transitive ?? false,

          label: input.label ?? null,
        });

        // Create scope cells if provided — one multi-row insert, not N.
        if (input.healthCheckRules && input.healthCheckRules.length > 0) {
          await tx.insert(dependencyHealthCheckRules).values(
            input.healthCheckRules.map((rule) => ({
              id: generateId(),
              dependencyId: id,
              healthCheckId: rule.healthCheckId ?? null,
              environmentId: rule.environmentId ?? null,
              overrideImpactType: rule.overrideImpactType,
            })),
          );
        }

        const result = await this.getDependencyById(id, tx);
        if (!result) {
          throw new Error("Failed to create dependency");
        }
        return result;
      },
    });
    await this.announceLinksChanged();
    return created;
  }

  /**
   * Update an existing dependency.
   */
  async updateDependency(
    input: UpdateDependencyInput,
  ): Promise<Dependency | undefined> {
    // Batched: existence check, update, rule replace (delete + one multi-row
    // insert), and reload all run under one SET LOCAL search_path.
    return withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        const [existing] = await tx
          .select()
          .from(dependencies)
          .where(eq(dependencies.id, input.id));

        if (!existing) return;

        const updateData: Partial<typeof dependencies.$inferInsert> = {
          updatedAt: new Date(),
        };
        if (input.impactType !== undefined)
          updateData.impactType = input.impactType;
        if (input.transitive !== undefined)
          updateData.transitive = input.transitive;
        if (input.label !== undefined) updateData.label = input.label;

        await tx
          .update(dependencies)
          .set(updateData)
          .where(eq(dependencies.id, input.id));

        // Replace health check rules if provided
        if (input.healthCheckRules !== undefined) {
          await tx
            .delete(dependencyHealthCheckRules)
            .where(eq(dependencyHealthCheckRules.dependencyId, input.id));

          // One multi-row insert, not N.
          if (input.healthCheckRules.length > 0) {
            await tx.insert(dependencyHealthCheckRules).values(
              input.healthCheckRules.map((rule) => ({
                id: generateId(),
                dependencyId: input.id,
                healthCheckId: rule.healthCheckId ?? null,
                environmentId: rule.environmentId ?? null,
                overrideImpactType: rule.overrideImpactType,
              })),
            );
          }
        }

        return this.getDependencyById(input.id, tx);
      },
    });
  }

  /**
   * Delete a dependency.
   */
  async deleteDependency(id: string): Promise<boolean> {
    // Batched: the existence check and the delete run under one SET LOCAL
    // search_path (a single transaction) instead of two standalone queries.
    const deleted = await withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        const [existing] = await tx
          .select()
          .from(dependencies)
          .where(eq(dependencies.id, id));

        if (!existing) return false;

        // Cascade delete handles health check rules
        await tx.delete(dependencies).where(eq(dependencies.id, id));
        return true;
      },
    });
    if (deleted) await this.announceLinksChanged();
    return deleted;
  }

  /**
   * Remove all dependencies referencing a system (both as source and target).
   * Called when a system is deleted from the catalog. Returns the ids of the
   * edges that were removed.
   */
  async removeSystemDependencies(systemId: string): Promise<string[]> {
    const removed = await this.db
      .delete(dependencies)
      .where(
        or(
          eq(dependencies.sourceSystemId, systemId),
          eq(dependencies.targetSystemId, systemId),
        ),
      )
      .returning({ id: dependencies.id });
    if (removed.length > 0) await this.announceLinksChanged();
    return removed.map((row) => row.id);
  }

  /**
   * Get a single dependency by ID with health check rules.
   */
  async getDependencyById(
    id: string,
    runner?: Runner,
  ): Promise<Dependency | undefined> {
    // When composed inside a write's `withScopedTransaction`, the caller
    // passes its `tx` so both reads join that batch. Called standalone, wrap
    // the two reads in one transaction so they share a single SET LOCAL
    // search_path instead of opening one per query.
    if (runner) return this.loadDependencyById(runner, id);
    return withScopedTransaction({
      db: this.db,
      run: (tx) => this.loadDependencyById(tx, id),
    });
  }

  /** The two reads behind {@link getDependencyById}, on a supplied runner. */
  private async loadDependencyById(
    runner: Runner,
    id: string,
  ): Promise<Dependency | undefined> {
    const [row] = await runner
      .select()
      .from(dependencies)
      .where(eq(dependencies.id, id));

    if (!row) return undefined;

    const rules = await runner
      .select()
      .from(dependencyHealthCheckRules)
      .where(eq(dependencyHealthCheckRules.dependencyId, id));

    return {
      ...row,

      label: row.label ?? null,
      healthCheckRules: rules.length > 0 ? rules : undefined,
    };
  }

  /**
   * Batched reactive-state read for the `dependency-edge` entity (Model B
   * plugin-backed `read` accessor). Given dependency ids, return the reactive
   * subset `{ sourceSystemId, targetSystemId, impactType, transitive }` for
   * each that exists (missing ids omitted). Reads the AUTHORITATIVE
   * `dependencies` table — no framework `entity_state` storage. This is the
   * single source of truth `handle.mutate` snapshots `prev` from and
   * `get`/`getMany`/scope enrichment route through.
   */
  async getManyEntityStates(
    ids: ReadonlyArray<string>,
  ): Promise<
    Record<
      string,
      {
        sourceSystemId: string;
        targetSystemId: string;
        impactType: ImpactType;
        transitive: boolean;
      }
    >
  > {
    if (ids.length === 0) return {};

    const rows = await this.db
      .select({
        id: dependencies.id,
        sourceSystemId: dependencies.sourceSystemId,
        targetSystemId: dependencies.targetSystemId,
        impactType: dependencies.impactType,
        transitive: dependencies.transitive,
      })
      .from(dependencies)
      .where(inArray(dependencies.id, [...ids]));

    const out: Record<
      string,
      {
        sourceSystemId: string;
        targetSystemId: string;
        impactType: ImpactType;
        transitive: boolean;
      }
    > = {};
    for (const row of rows) {
      out[row.id] = {
        sourceSystemId: row.sourceSystemId,
        targetSystemId: row.targetSystemId,
        impactType: row.impactType,
        transitive: row.transitive,
      };
    }
    return out;
  }

  // ===========================================================================
  // NODE POSITIONS
  // ===========================================================================

  /**
   * Get saved node positions for a user.
   */
  async getNodePositions(userId: string): Promise<NodePosition[]> {
    const rows = await this.db
      .select()
      .from(nodePositions)
      .where(eq(nodePositions.userId, userId));

    return rows.map((r) => ({
      systemId: r.systemId,
      x: r.x,
      y: r.y,
    }));
  }

  /**
   * Save node positions for a user (replace all).
   */
  async saveNodePositions({
    userId,
    positions,
  }: {
    userId: string;
    positions: NodePosition[];
  }): Promise<void> {
    // Replace-all: the delete and the insert of the new set run under one
    // SET LOCAL search_path, and the former per-position insert loop collapses
    // into a single multi-row insert (set-based).
    await withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        // Delete existing positions for this user
        await tx.delete(nodePositions).where(eq(nodePositions.userId, userId));

        // Insert new positions — one multi-row insert, not N.
        if (positions.length > 0) {
          await tx.insert(nodePositions).values(
            positions.map((pos) => ({
              id: generateId(),
              userId,
              systemId: pos.systemId,
              x: pos.x,
              y: pos.y,
            })),
          );
        }
      },
    });
  }

  // ===========================================================================
  // CYCLE DETECTION
  // ===========================================================================

  /**
   * Detect if adding an edge from source → target would create a cycle.
   * Uses DFS from the target system following existing edges.
   * Returns the cycle path if found, or undefined if safe.
   */
  async detectCycle(
    {
      sourceSystemId,
      targetSystemId,
    }: {
      sourceSystemId: string;
      targetSystemId: string;
    },
    runner: Runner = this.db,
  ): Promise<string[] | undefined> {
    // Load all edges for traversal. `runner` lets a wrapping write pass its
    // `tx` so this read joins the same batch (and sees the same snapshot) as
    // the duplicate check and insert around it.
    const allEdges = await runner
      .select({
        sourceSystemId: dependencies.sourceSystemId,
        targetSystemId: dependencies.targetSystemId,
      })
      .from(dependencies);

    // Build adjacency map: for each system, which systems does it depend on (upstream)?
    // Edge direction: source depends on target, so source → target
    // To detect cycles, we follow: target → (what depends on target as its upstream)
    // i.e., we need to check: can we reach sourceSystemId by following edges from targetSystemId?
    // An edge (A, B) means A depends on B. If we're adding (source, target),
    // we need to check if following existing edges from source as a target,
    // we can reach target. More precisely: does target already transitively depend on source?

    // Build: for each node, what are its upstream dependencies (targetSystemId values)?
    const upstreamMap = new Map<string, string[]>();
    for (const edge of allEdges) {
      const existing = upstreamMap.get(edge.sourceSystemId) ?? [];
      existing.push(edge.targetSystemId);
      upstreamMap.set(edge.sourceSystemId, existing);
    }

    // DFS: starting from targetSystemId, follow its upstream dependencies
    // If we reach sourceSystemId, there's a cycle
    const visited = new Set<string>();
    const path: string[] = [sourceSystemId, targetSystemId];

    const dfs = (current: string): string[] | undefined => {
      if (current === sourceSystemId) {
        return path;
      }

      if (visited.has(current)) {
        return undefined;
      }
      visited.add(current);

      const upstreams = upstreamMap.get(current) ?? [];
      for (const upstream of upstreams) {
        path.push(upstream);
        const result = dfs(upstream);
        if (result) return result;
        path.pop();
      }

      return undefined;
    };

    return dfs(targetSystemId);
  }

  // ===========================================================================
  // HELPERS
  // ===========================================================================

  /**
   * Enrich dependency rows with their health check rules.
   */
  private async enrichWithRules(
    rows: (typeof dependencies.$inferSelect)[],
  ): Promise<Dependency[]> {
    if (rows.length === 0) return [];

    const ids = rows.map((r) => r.id);
    const allRules = await this.db
      .select()
      .from(dependencyHealthCheckRules)
      .where(inArray(dependencyHealthCheckRules.dependencyId, ids));

    const rulesByDep = new Map<
      string,
      (typeof dependencyHealthCheckRules.$inferSelect)[]
    >();
    for (const rule of allRules) {
      const existing = rulesByDep.get(rule.dependencyId) ?? [];
      existing.push(rule);
      rulesByDep.set(rule.dependencyId, existing);
    }

    return rows.map((row) => {
      const rules = rulesByDep.get(row.id);
      return {
        ...row,
         
        label: row.label ?? null,
        healthCheckRules: rules && rules.length > 0 ? rules : undefined,
      };
    });
  }
}
