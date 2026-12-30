import { containsPattern } from "@checkstack/backend-api";
import { eq, and, inArray, sql, type AnyColumn, type SQL } from "drizzle-orm";
import * as schema from "../schema";
import {
  readScopeSql,
  SafeDatabase,
  withScopedTransaction,
  type ScopedQueryRunner,
} from "@checkstack/backend-api";
import { v4 as uuidv4 } from "uuid";
import type { ReadScope } from "@checkstack/common";
import { diffSystemEnvironments } from "./environment-membership";
import {
  notifyTargetMembershipChanged,
  type TargetMembershipChange,
} from "../target-membership";

/** Reactive subset of a catalog system (the `catalog-system` entity state). */
type CatalogSystemEntityState = {
  name: string;
  description: string | null;
  metadata: Record<string, unknown>;
};

/** Reactive subset of a catalog group (the `catalog-group` entity state). */
type CatalogGroupEntityState = {
  name: string;
  metadata: Record<string, unknown>;
};

/**
 * Narrow the drizzle `json()` column (typed `unknown`) to the reactive
 * `Record<string, unknown>` metadata shape, defaulting non-object values
 * (null / scalars / arrays) to an empty object so the entity state is always
 * a well-formed record.
 */
function normalizeMetadata(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

// Type aliases for entity creation
type NewSystem = {
  name: string;
  description?: string;
  metadata?: Record<string, unknown>;
};

type NewContact = {
  systemId: string;
  type: "user" | "mailbox";
  userId?: string;
  email?: string;
  label?: string;
};

type NewGroup = {
  name: string;
  metadata?: Record<string, unknown>;
};

type NewEnvironment = {
  name: string;
  description?: string;
  metadata?: Record<string, unknown>;
};

/**
 * Case-insensitive substring match on `column` (SQL `ILIKE`). `%`, `_` and `\`
 * in the user's query are escaped so they match literally. Returns undefined
 * for an empty/whitespace query (no filter).
 */
export function nameContains({
  column,
  query,
}: {
  column: AnyColumn;
  query: string | undefined;
}): SQL | undefined {
  const trimmed = query?.trim();
  if (!trimmed) return undefined;
  return sql`${column} ILIKE ${containsPattern(trimmed)} ESCAPE '\\'`;
}

/** Upper bound used when a name search is given without an explicit limit. */
const MAX_LIST_LIMIT = 10_000;

/** A transaction handle of the catalog's scoped database. */
type CatalogTransaction = Parameters<
  Parameters<SafeDatabase<typeof schema>["transaction"]>[0]
>[0];

export class EntityService {
  private database: SafeDatabase<typeof schema>;
  private readonly reportMembership: (
    change: TargetMembershipChange,
  ) => Promise<void>;

  constructor(
    database: SafeDatabase<typeof schema>,
    options: {
      /**
       * Where membership changes are reported. Defaults to the automation
       * notifier; a transaction-bound twin defers them until it commits.
       */
      reportMembership?: (change: TargetMembershipChange) => Promise<void>;
    } = {},
  ) {
    this.database = database;
    this.reportMembership =
      options.reportMembership ?? notifyTargetMembershipChanged;
  }

  /**
   * Run `run` in ONE database transaction with a twin of this service bound
   * to it, so a caller can perform several writes AND record an outbox hook
   * (`emitResourceLifecycle({ tx })`) atomically: the event commits or rolls
   * back with the write. Membership notifications the twin's writes produce
   * are held back and sent only AFTER the transaction commits (automations
   * re-evaluate against committed rows); a rollback sends none.
   */
  async inTransaction<T>({
    run,
  }: {
    run: (args: { tx: CatalogTransaction; store: EntityService }) => Promise<T>;
  }): Promise<T> {
    const pending: TargetMembershipChange[] = [];
    const result = await this.database.transaction(async (tx) =>
      run({
        tx,
        store: new EntityService(tx as unknown as SafeDatabase<typeof schema>, {
          reportMembership: async (change) => {
            pending.push(change);
          },
        }),
      }),
    );
    for (const change of pending) {
      await this.reportMembership(change);
    }
    return result;
  }

  // Systems
  /**
   * All systems, or - with `query` - only those whose name contains it
   * (case-insensitive, SQL `ILIKE`), ordered by name so results are stable.
   * `limit` is NOT applied here: the caller narrows to readable systems first
   * and trims afterwards, otherwise unreadable rows would eat the limit.
   */
  async getSystems({
    query,
    ordered,
    scope,
    limit,
  }: {
    query?: string;
    ordered?: boolean;
    /** The caller's read scope: applied in the query, before `limit`. */
    scope?: ReadScope;
    limit?: number;
  } = {}) {
    const where = and(
      nameContains({ column: schema.systems.name, query }),
      scope ? readScopeSql({ scope, column: schema.systems.id }) : undefined,
    );
    if (!where && !ordered && limit === undefined) {
      return this.database.select().from(schema.systems);
    }
    const base = this.database
      .select()
      .from(schema.systems)
      .where(where)
      .orderBy(schema.systems.name);
    return limit === undefined ? base : base.limit(limit);
  }

  async getSystem(id: string) {
    const result = await this.database
      .select()
      .from(schema.systems)
      .where(eq(schema.systems.id, id));
    return result.at(0);
  }

  /**
   * Look up a system by name, CASE-INSENSITIVELY. Used for the friendly
   * pre-write uniqueness check on create/rename; the `systems_name_unique`
   * functional index (`lower(name)`) is the actual race-safe guard, and this
   * mirrors its case-folding so the pre-check catches "Api" vs "api" too (a
   * case-sensitive `eq` would miss it and leave only the generic DB conflict).
   * Returns the first match, or undefined when the name is free.
   */
  async getSystemByName(name: string) {
    const result = await this.database
      .select()
      .from(schema.systems)
      .where(sql`lower(${schema.systems.name}) = lower(${name})`);
    return result.at(0);
  }

  /**
   * Create a system.
   *
   * `id` may be supplied by the caller so the reactive `catalog-system`
   * entity can be keyed on a known id BEFORE the insert runs (the create's
   * `prev` snapshot must read the not-yet-existing row as absent — see
   * §10.4). When omitted, a fresh id is generated. The id is server-owned
   * either way.
   */
  async createSystem(data: NewSystem, id: string = uuidv4()) {
    const result = await this.database
      .insert(schema.systems)
      .values({ id, ...data })
      .returning();
    return result[0];
  }

  /** `description: null` clears the stored description; `undefined` leaves it. */
  async updateSystem(
    id: string,
    data: Partial<Omit<NewSystem, "description">> & {
      description?: string | null;
    },
  ) {
    const result = await this.database
      .update(schema.systems)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(schema.systems.id, id))
      .returning();
    return result.at(0);
  }

  /**
   * Set a system's metadata from what it is NOW: the row stays locked from the
   * read to the write, so two callers changing different keys both keep their
   * change. Call it inside {@link inTransaction}. `undefined` for an unknown id.
   */
  async updateSystemMetadata({
    id,
    next,
  }: {
    id: string;
    next: (current: Record<string, unknown>) => Record<string, unknown>;
  }) {
    const [current] = await this.database
      .select({ metadata: schema.systems.metadata })
      .from(schema.systems)
      .where(eq(schema.systems.id, id))
      .for("update");
    if (!current) return;
    const metadata = next(normalizeMetadata(current.metadata));
    const row = await this.updateSystem(id, { metadata });
    return row && { ...row, metadata };
  }

  /** `true` when a row was actually deleted (`false` for an unknown id). */
  async deleteSystem(id: string): Promise<boolean> {
    const removed = await this.database
      .delete(schema.systems)
      .where(eq(schema.systems.id, id))
      .returning({ id: schema.systems.id });
    if (removed.length === 0) return false;
    // The system leaves every group, environment and target that names it.
    await this.reportMembership({ dimension: "systems", ids: [id] });
    return true;
  }

  /**
   * Batched reactive-state read for the `catalog-system` entity (Model B
   * plugin-backed `read` accessor). Given system ids, return the reactive
   * subset `{ name, description, metadata }` for each that exists (missing
   * ids omitted). Reads the AUTHORITATIVE `systems` table — no framework
   * `entity_state` storage. This is the single source of truth
   * `handle.mutate` snapshots `prev` from and `get`/`getMany`/scope
   * enrichment route through.
   */
  async getManySystemEntityStates(
    ids: ReadonlyArray<string>,
  ): Promise<Record<string, CatalogSystemEntityState>> {
    if (ids.length === 0) return {};
    const rows = await this.database
      .select({
        id: schema.systems.id,
        name: schema.systems.name,
        description: schema.systems.description,
        metadata: schema.systems.metadata,
      })
      .from(schema.systems)
      .where(inArray(schema.systems.id, [...ids]));

    const out: Record<string, CatalogSystemEntityState> = {};
    for (const row of rows) {
      out[row.id] = {
        name: row.name,
        description: row.description ?? null,
        metadata: normalizeMetadata(row.metadata),
      };
    }
    return out;
  }

  // System Contacts
  async getContactsForSystem(systemId: string) {
    return this.database
      .select()
      .from(schema.systemContacts)
      .where(eq(schema.systemContacts.systemId, systemId));
  }

  async addContact(data: NewContact) {
    const result = await this.database
      .insert(schema.systemContacts)
      .values({ id: uuidv4(), ...data })
      .returning();
    return result[0];
  }

  // Scoped by BOTH the contact id and its parent systemId so a manager of one
  // system cannot delete another system's contact by passing a foreign contact
  // id (the instanceAccess check only proves manage on `systemId`). Returns the
  // deleted row, or undefined when nothing matched both predicates.
  async removeContact({
    contactId,
    systemId,
  }: {
    contactId: string;
    systemId: string;
  }) {
    const result = await this.database
      .delete(schema.systemContacts)
      .where(
        and(
          eq(schema.systemContacts.id, contactId),
          eq(schema.systemContacts.systemId, systemId),
        ),
      )
      .returning();
    return result[0];
  }

  async deleteContactsByUserId(userId: string) {
    await this.database
      .delete(schema.systemContacts)
      .where(eq(schema.systemContacts.userId, userId));
  }

  // System Links — free-form URLs attached to a system
  async getLinksForSystem(systemId: string) {
    return this.database
      .select()
      .from(schema.systemLinks)
      .where(eq(schema.systemLinks.systemId, systemId));
  }

  async addLink(props: { systemId: string; label?: string; url: string }) {
    const result = await this.database
      .insert(schema.systemLinks)
      .values({ id: uuidv4(), ...props })
      .returning();
    return result[0];
  }

  // Edit a link in place, scoped by BOTH the link id and its parent systemId
  // (anti-spoof, same reasoning as removeLink): a manager of one system cannot
  // edit another system's link by passing a foreign link id. Only the provided
  // fields change; returns the updated row, or undefined when nothing matched
  // both predicates.
  async updateLink({
    linkId,
    systemId,
    label,
    url,
  }: {
    linkId: string;
    systemId: string;
    /** `null` clears the label. */
    label?: string | null;
    url?: string;
  }) {
    const scope = and(
      eq(schema.systemLinks.id, linkId),
      eq(schema.systemLinks.systemId, systemId),
    );
    const updateData: Partial<typeof schema.systemLinks.$inferInsert> = {};
    if (label !== undefined) updateData.label = label;
    if (url !== undefined) updateData.url = url;
    if (Object.keys(updateData).length === 0) {
      const [existing] = await this.database
        .select()
        .from(schema.systemLinks)
        .where(scope);
      return existing;
    }
    const result = await this.database
      .update(schema.systemLinks)
      .set(updateData)
      .where(scope)
      .returning();
    return result[0];
  }

  // Scoped by BOTH the link id and its parent systemId so a manager of one
  // system cannot delete another system's link by passing a foreign link id
  // (the instanceAccess check only proves manage on `systemId`). Returns the
  // deleted row, or undefined when nothing matched both predicates.
  async removeLink({ linkId, systemId }: { linkId: string; systemId: string }) {
    const result = await this.database
      .delete(schema.systemLinks)
      .where(
        and(
          eq(schema.systemLinks.id, linkId),
          eq(schema.systemLinks.systemId, systemId),
        ),
      )
      .returning();
    return result[0];
  }

  // Groups

  /**
   * Read all groups (persisted browse order) plus their system memberships and
   * join them in-memory. Threaded onto a `runner` (the scoped db OR a
   * transaction handle) so it composes inside a batching transaction — e.g.
   * `getEntitiesTopology` reads systems on the SAME `tx`.
   */
  private async readGroupsPopulated(
    runner: ScopedQueryRunner<typeof schema>,
    { query, limit }: { query?: string; limit?: number } = {},
  ) {
    // Fetch groups in persisted browse order (sortOrder asc). A stable
    // tiebreak on createdAt keeps equal sortOrder deterministic. With a name
    // `query` and/or `limit` the narrowing happens in SQL.
    const where = nameContains({ column: schema.groups.name, query });
    const allGroups =
      where || limit !== undefined
        ? await runner
            .select()
            .from(schema.groups)
            .where(where)
            .orderBy(schema.groups.sortOrder, schema.groups.createdAt)
            .limit(limit ?? MAX_LIST_LIMIT)
        : await runner
            .select()
            .from(schema.groups)
            .orderBy(schema.groups.sortOrder, schema.groups.createdAt);

    // Fetch all system-group associations
    const associations = await runner.select().from(schema.systemsGroups);

    // Build a map of groupId -> systemIds[]
    const groupSystemsMap = new Map<string, string[]>();
    for (const assoc of associations) {
      const existing = groupSystemsMap.get(assoc.groupId) ?? [];
      existing.push(assoc.systemId);
      groupSystemsMap.set(assoc.groupId, existing);
    }

    // Attach systemIds to each group
    return allGroups.map((group) => ({
      ...group,
      systemIds: groupSystemsMap.get(group.id) ?? [],
    }));
  }

  async getGroups({ query, limit }: { query?: string; limit?: number } = {}) {
    // Batch the 2 reads (groups + all memberships) into ONE scoped transaction
    // so the fan-out pays a single BEGIN/SET LOCAL/COMMIT and holds one
    // connection instead of 2 standalone scoped queries. See
    // withScopedTransaction.
    return withScopedTransaction({
      db: this.database,
      run: (tx) => this.readGroupsPopulated(tx, { query, limit }),
    });
  }

  /**
   * Batched topology read for `getEntities`: systems + groups (with their
   * system memberships) under ONE scoped transaction, so the whole read pays a
   * single BEGIN/SET LOCAL/COMMIT instead of the 3 standalone scoped queries
   * `getSystems()` + `getGroups()` would issue back-to-back. Output shape is
   * identical to `{ systems: getSystems(), groups: getGroups() }`.
   */
  async getEntitiesTopology() {
    return withScopedTransaction({
      db: this.database,
      run: async (tx) => {
        const systems = await tx.select().from(schema.systems);
        const groups = await this.readGroupsPopulated(tx);
        return { systems, groups };
      },
    });
  }

  /**
   * Create a group.
   *
   * `id` may be supplied so the reactive `catalog-group` entity can be keyed
   * on a known id BEFORE the insert runs (the create's `prev` snapshot must
   * read the not-yet-existing row as absent — see §10.4). When omitted, a
   * fresh id is generated. The id is server-owned either way.
   */
  async createGroup(data: NewGroup, id: string = uuidv4()) {
    // Append new groups after the current maximum so a fresh group lands at the
    // end of the persisted browse order rather than colliding on the default 0.
    //
    // Wrapping the max(sortOrder) read and the insert in ONE scoped transaction
    // both collapses the two standalone scoped queries into a single
    // BEGIN/SET LOCAL/COMMIT AND tightens the read-then-insert race: the max
    // read and the insert now run back-to-back on one connection inside one
    // transaction with no await interleaving between them, instead of two
    // separate auto-committed statements a concurrent create could slot into.
    return withScopedTransaction({
      db: this.database,
      run: async (tx) => {
        const [{ maxOrder } = { maxOrder: null }] = await tx
          .select({
            maxOrder: sql<number | null>`max(${schema.groups.sortOrder})`,
          })
          .from(schema.groups);
        const nextSortOrder = (maxOrder ?? -1) + 1;
        const result = await tx
          .insert(schema.groups)
          .values({ id, sortOrder: nextSortOrder, ...data })
          .returning();
        return result[0];
      },
    });
  }

  /**
   * Persist a new browse order for groups. Each id in `orderedIds` is assigned
   * a `sortOrder` equal to its position in the array. Ids not present are left
   * untouched. Runs in a single transaction so the reorder is atomic.
   */
  async reorderGroups(orderedIds: string[]) {
    if (orderedIds.length === 0) return;
    await this.database.transaction(async (tx) => {
      for (const [index, id] of orderedIds.entries()) {
        await tx
          .update(schema.groups)
          .set({ sortOrder: index, updatedAt: new Date() })
          .where(eq(schema.groups.id, id));
      }
    });
  }

  async updateGroup(id: string, data: Partial<NewGroup>) {
    const result = await this.database
      .update(schema.groups)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(schema.groups.id, id))
      .returning();
    return result.at(0);
  }

  /** `true` when a row was actually deleted (`false` for an unknown id). */
  async deleteGroup(id: string): Promise<boolean> {
    const removed = await this.database
      .delete(schema.groups)
      .where(eq(schema.groups.id, id))
      .returning({ id: schema.groups.id });
    // The cascade drops its memberships; re-evaluation is idempotent.
    await this.reportMembership({ dimension: "groups", ids: [id] });
    return removed.length > 0;
  }

  /**
   * Batched reactive-state read for the `catalog-group` entity (Model B
   * plugin-backed `read` accessor). Given group ids, return the reactive
   * subset `{ name, metadata }` for each that exists (missing ids omitted).
   * Reads the AUTHORITATIVE `groups` table — no framework `entity_state`
   * storage.
   */
  async getManyGroupEntityStates(
    ids: ReadonlyArray<string>,
  ): Promise<Record<string, CatalogGroupEntityState>> {
    if (ids.length === 0) return {};
    const rows = await this.database
      .select({
        id: schema.groups.id,
        name: schema.groups.name,
        metadata: schema.groups.metadata,
      })
      .from(schema.groups)
      .where(inArray(schema.groups.id, [...ids]));

    const out: Record<string, CatalogGroupEntityState> = {};
    for (const row of rows) {
      out[row.id] = {
        name: row.name,
        metadata: normalizeMetadata(row.metadata),
      };
    }
    return out;
  }

  async getGroupsForSystem(systemId: string) {
    const associations = await this.database
      .select()
      .from(schema.systemsGroups)
      .where(eq(schema.systemsGroups.systemId, systemId));

    return associations;
  }

  /** `true` when a membership was added (`false` when it already existed). */
  async addSystemToGroup(props: {
    groupId: string;
    systemId: string;
  }): Promise<boolean> {
    const { groupId, systemId } = props;
    const inserted = await this.database
      .insert(schema.systemsGroups)
      .values({ groupId, systemId })
      .onConflictDoNothing()
      .returning({ groupId: schema.systemsGroups.groupId });
    if (inserted.length > 0) {
      await this.reportMembership({
        dimension: "groups",
        ids: [groupId],
      });
    }
    return inserted.length > 0;
  }

  /** `true` when a membership was removed (`false` when none existed). */
  async removeSystemFromGroup(props: {
    groupId: string;
    systemId: string;
  }): Promise<boolean> {
    const { groupId, systemId } = props;
    const removed = await this.database
      .delete(schema.systemsGroups)
      .where(
        and(
          eq(schema.systemsGroups.groupId, groupId),
          eq(schema.systemsGroups.systemId, systemId),
        ),
      )
      .returning({ groupId: schema.systemsGroups.groupId });
    if (removed.length > 0) {
      await this.reportMembership({
        dimension: "groups",
        ids: [groupId],
      });
    }
    return removed.length > 0;
  }

  // Environments — instance-wide catalog primitive (M:N with systems)
  async getEnvironments({
    query,
    limit,
  }: { query?: string; limit?: number } = {}) {
    // Batch the 2 reads (environments + all memberships) into ONE scoped
    // transaction — a single BEGIN/SET LOCAL/COMMIT for the fan-out.
    return withScopedTransaction({
      db: this.database,
      run: async (tx) => {
        const where = nameContains({ column: schema.environments.name, query });
        const allEnvironments =
          where || limit !== undefined
            ? await tx
                .select()
                .from(schema.environments)
                .where(where)
                .orderBy(schema.environments.name)
                .limit(limit ?? MAX_LIST_LIMIT)
            : await tx.select().from(schema.environments);

        const associations = await tx.select().from(schema.systemsEnvironments);

        const envSystemsMap = new Map<string, string[]>();
        for (const assoc of associations) {
          const existing = envSystemsMap.get(assoc.environmentId) ?? [];
          existing.push(assoc.systemId);
          envSystemsMap.set(assoc.environmentId, existing);
        }

        return allEnvironments.map((environment) => ({
          ...environment,
          systemIds: envSystemsMap.get(environment.id) ?? [],
        }));
      },
    });
  }

  async getEnvironment(id: string) {
    // Batch the environment read + its membership read into ONE scoped
    // transaction (single BEGIN/SET LOCAL/COMMIT).
    return withScopedTransaction({
      db: this.database,
      run: async (tx) => {
        const rows = await tx
          .select()
          .from(schema.environments)
          .where(eq(schema.environments.id, id));
        const environment = rows[0];
        if (!environment) return;
        const associations = await tx
          .select()
          .from(schema.systemsEnvironments)
          .where(eq(schema.systemsEnvironments.environmentId, id));
        return {
          ...environment,
          systemIds: associations.map((a) => a.systemId),
        };
      },
    });
  }

  /**
   * Read environment records for `ids` (with systemIds), joining memberships
   * in-memory. Threaded onto a `runner` so it composes inside a batching
   * transaction — `getEnvironmentsByIds` and `getEnvironmentsForSystemPopulated`
   * both run it on their own `tx`.
   */
  private async readEnvironmentsByIds(
    runner: ScopedQueryRunner<typeof schema>,
    ids: ReadonlyArray<string>,
  ) {
    if (ids.length === 0) return [];
    const rows = await runner
      .select()
      .from(schema.environments)
      .where(inArray(schema.environments.id, [...ids]));
    if (rows.length === 0) return [];
    const associations = await runner
      .select()
      .from(schema.systemsEnvironments)
      .where(inArray(schema.systemsEnvironments.environmentId, [...ids]));
    const envSystemsMap = new Map<string, string[]>();
    for (const assoc of associations) {
      const existing = envSystemsMap.get(assoc.environmentId) ?? [];
      existing.push(assoc.systemId);
      envSystemsMap.set(assoc.environmentId, existing);
    }
    return rows.map((environment) => ({
      ...environment,
      systemIds: envSystemsMap.get(environment.id) ?? [],
    }));
  }

  /**
   * Resolve a set of environment ids to their full records (with systemIds).
   * Unknown ids are silently dropped. Used by the cross-plugin
   * `resolveEnvironments` read for the explicit-subset fan-out case. The 2
   * reads run under ONE scoped transaction.
   */
  async getEnvironmentsByIds(ids: ReadonlyArray<string>) {
    if (ids.length === 0) return [];
    return withScopedTransaction({
      db: this.database,
      run: (tx) => this.readEnvironmentsByIds(tx, ids),
    });
  }

  /**
   * Resolve a system's environments (full records with systemIds) under ONE
   * scoped transaction: read the system's memberships, then the environment
   * records for those ids. Collapses two standalone scoped reads into a single
   * BEGIN/SET LOCAL/COMMIT. Output is identical to
   * `getEnvironmentsByIds(getEnvironmentsForSystem(systemId).map(...))`.
   */
  async getEnvironmentsForSystemPopulated(systemId: string) {
    return withScopedTransaction({
      db: this.database,
      run: async (tx) => {
        const memberships = await tx
          .select()
          .from(schema.systemsEnvironments)
          .where(eq(schema.systemsEnvironments.systemId, systemId));
        return this.readEnvironmentsByIds(
          tx,
          memberships.map((m) => m.environmentId),
        );
      },
    });
  }

  async createEnvironment(data: NewEnvironment, id: string = uuidv4()) {
    const result = await this.database
      .insert(schema.environments)
      .values({ id, ...data })
      .returning();
    return result[0];
  }

  /** `description: null` clears the stored description; `undefined` leaves it. */
  async updateEnvironment(
    id: string,
    data: Partial<Omit<NewEnvironment, "description">> & {
      description?: string | null;
    },
  ) {
    const result = await this.database
      .update(schema.environments)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(schema.environments.id, id))
      .returning();
    return result.at(0);
  }

  /** `true` when a row was actually deleted (`false` for an unknown id). */
  async deleteEnvironment(id: string): Promise<boolean> {
    const removed = await this.database
      .delete(schema.environments)
      .where(eq(schema.environments.id, id))
      .returning({ id: schema.environments.id });
    // The cascade drops its links; re-evaluation is idempotent.
    await this.reportMembership({ dimension: "environments", ids: [id] });
    return removed.length > 0;
  }

  /**
   * Set (or, with `environmentId: null`, clear) the organization's default
   * environment. Runs in ONE scoped transaction: verify the target exists,
   * clear the current default, then flag the new one - in that order, so the
   * `environments_single_default` partial unique index never sees two `true`
   * rows. Returns `{ found: false }` (and writes nothing) when the target id
   * does not exist.
   */
  async setDefaultEnvironment({
    environmentId,
  }: {
    environmentId: string | null;
  }): Promise<{
    found: boolean;
    defaultEnvironmentId: string | null;
    /** Every environment whose default flag flipped (old and new default). */
    changedIds: string[];
  }> {
    return withScopedTransaction({
      db: this.database,
      run: async (tx) => {
        if (environmentId !== null) {
          const existing = await tx
            .select({ id: schema.environments.id })
            .from(schema.environments)
            .where(eq(schema.environments.id, environmentId));
          if (existing.length === 0) {
            return { found: false, defaultEnvironmentId: null, changedIds: [] };
          }
        }
        const previous = await tx
          .update(schema.environments)
          .set({ isDefault: false })
          .where(eq(schema.environments.isDefault, true))
          .returning({ id: schema.environments.id });
        if (environmentId !== null) {
          await tx
            .update(schema.environments)
            .set({ isDefault: true })
            .where(eq(schema.environments.id, environmentId));
        }
        const changedIds = new Set(previous.map((row) => row.id));
        if (environmentId !== null) changedIds.add(environmentId);
        return {
          found: true,
          defaultEnvironmentId: environmentId,
          changedIds: [...changedIds],
        };
      },
    });
  }

  async getEnvironmentsForSystem(systemId: string) {
    return this.database
      .select()
      .from(schema.systemsEnvironments)
      .where(eq(schema.systemsEnvironments.systemId, systemId));
  }

  async getSystemsForEnvironment(environmentId: string) {
    return this.database
      .select()
      .from(schema.systemsEnvironments)
      .where(eq(schema.systemsEnvironments.environmentId, environmentId));
  }

  async addSystemToEnvironment(props: {
    environmentId: string;
    systemId: string;
  }) {
    const { environmentId, systemId } = props;
    const inserted = await this.database
      .insert(schema.systemsEnvironments)
      .values({ environmentId, systemId })
      .onConflictDoNothing()
      .returning({ environmentId: schema.systemsEnvironments.environmentId });
    if (inserted.length > 0) {
      await this.reportMembership({
        dimension: "environments",
        ids: [environmentId],
      });
    }
  }

  async removeSystemFromEnvironment(props: {
    environmentId: string;
    systemId: string;
  }) {
    const { environmentId, systemId } = props;
    const removed = await this.database
      .delete(schema.systemsEnvironments)
      .where(
        and(
          eq(schema.systemsEnvironments.environmentId, environmentId),
          eq(schema.systemsEnvironments.systemId, systemId),
        ),
      )
      .returning({ environmentId: schema.systemsEnvironments.environmentId });
    if (removed.length > 0) {
      await this.reportMembership({
        dimension: "environments",
        ids: [environmentId],
      });
    }
  }

  /**
   * Replace a system's environment memberships so it belongs to EXACTLY
   * `environmentIds`. Reads the current memberships, diffs against the desired
   * set, then applies the N adds + M removes — all inside ONE scoped
   * transaction. This both collapses the read + N·M writes into a single
   * BEGIN/SET LOCAL/COMMIT and makes the swap atomic: no partial membership
   * state (some rows added, others not yet removed) is ever observable.
   */
  /** `true` when the system's environment links actually changed. */
  async setSystemEnvironments(props: {
    systemId: string;
    environmentIds: ReadonlyArray<string>;
  }): Promise<boolean> {
    const { systemId, environmentIds } = props;
    const changed = await withScopedTransaction({
      db: this.database,
      run: async (tx) => {
        const current = await tx
          .select()
          .from(schema.systemsEnvironments)
          .where(eq(schema.systemsEnvironments.systemId, systemId));
        const { toAdd, toRemove } = diffSystemEnvironments({
          current: current.map((row) => row.environmentId),
          desired: [...environmentIds],
        });
        for (const environmentId of toAdd) {
          await tx
            .insert(schema.systemsEnvironments)
            .values({ environmentId, systemId })
            .onConflictDoNothing();
        }
        for (const environmentId of toRemove) {
          await tx
            .delete(schema.systemsEnvironments)
            .where(
              and(
                eq(schema.systemsEnvironments.environmentId, environmentId),
                eq(schema.systemsEnvironments.systemId, systemId),
              ),
            );
        }
        return [...toAdd, ...toRemove];
      },
    });
    // After the commit, so a re-evaluation reads the new links.
    if (changed.length > 0) {
      await this.reportMembership({
        dimension: "environments",
        ids: changed,
      });
    }
    return changed.length > 0;
  }

  /**
   * Attach and detach single environments without reading the set first, so two
   * writers cannot undo each other. `true` when a link actually changed.
   */
  async changeSystemEnvironments({
    systemId,
    add,
    remove,
  }: {
    systemId: string;
    add: ReadonlyArray<string>;
    remove: ReadonlyArray<string>;
  }): Promise<boolean> {
    const changed = await withScopedTransaction({
      db: this.database,
      run: async (tx) => {
        const { systemsEnvironments: links } = schema;
        const added =
          add.length === 0
            ? []
            : await tx
                .insert(links)
                .values(add.map((environmentId) => ({ environmentId, systemId })))
                .onConflictDoNothing()
                .returning({ environmentId: links.environmentId });
        const removed =
          remove.length === 0
            ? []
            : await tx
                .delete(links)
                .where(
                  and(
                    eq(links.systemId, systemId),
                    inArray(links.environmentId, [...remove]),
                  ),
                )
                .returning({ environmentId: links.environmentId });
        return [...added, ...removed].map(({ environmentId }) => environmentId);
      },
    });
    if (changed.length > 0) {
      await this.reportMembership({ dimension: "environments", ids: changed });
    }
    return changed.length > 0;
  }
}
