import { and, eq, inArray, lt } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";

type Db = SafeDatabase<typeof schema>;

/** How long a rendered button keeps working. */
export const INTERACTION_ACTION_TTL_MS = 7 * 24 * 3_600_000;
/** How long an unlinked clicker has to confirm the link in Checkstack. */
export const LINK_REQUEST_TTL_MS = 15 * 60_000;
/** How long a seen signed delivery is remembered (covers every platform's replay window). */
export const REPLAY_TTL_MS = 15 * 60_000;

export interface StoredAction {
  id: string;
  actionId: string;
  params: Record<string, unknown>;
  strategyQualifiedId: string;
  recipientUserId: string;
  expiresAt: Date;
}

export interface LinkRequest {
  id: string;
  strategyQualifiedId: string;
  externalUserId: string;
  displayName: string | null;
  expiresAt: Date;
}

export interface ChannelIdentity {
  strategyQualifiedId: string;
  externalUserId: string;
  userId: string;
  displayName: string | null;
  linkedAt: Date;
}

export interface InteractionStore {
  /** Create one action handle per recipient in ONE insert; returns userId -> handle id. */
  createActions(args: {
    actionId: string;
    params: Record<string, unknown>;
    strategyQualifiedId: string;
    recipients: Array<{ userId: string; notificationId: string | null }>;
    expiresAt: Date;
  }): Promise<Map<string, string>>;
  getAction(args: { id: string }): Promise<StoredAction | undefined>;

  /** Record a signed delivery; `false` means it was already seen (a replay). */
  recordReplay(args: { replayKey: string; expiresAt: Date }): Promise<boolean>;

  findIdentity(args: {
    strategyQualifiedId: string;
    externalUserId: string;
  }): Promise<ChannelIdentity | undefined>;
  listIdentities(args: { userId: string }): Promise<ChannelIdentity[]>;
  /** Link (or re-link) a chat account to a user. Refuses to steal another user's link. */
  linkIdentity(args: {
    strategyQualifiedId: string;
    externalUserId: string;
    userId: string;
    displayName: string | null;
  }): Promise<{ ok: true } | { ok: false; reason: "linked-to-other-user" }>;
  unlinkIdentity(args: {
    userId: string;
    strategyQualifiedId: string;
    externalUserId: string;
  }): Promise<void>;
  deleteIdentitiesOfUser(args: { userId: string }): Promise<void>;

  createLinkRequest(args: {
    strategyQualifiedId: string;
    externalUserId: string;
    displayName: string | null;
    expiresAt: Date;
  }): Promise<string>;
  getLinkRequest(args: { id: string }): Promise<LinkRequest | undefined>;
  deleteLinkRequest(args: { id: string }): Promise<void>;

  /** Drop expired actions, link requests and replay keys. */
  pruneExpired(args: { now: Date }): Promise<void>;
}

export function createInteractionStore({ db }: { db: Db }): InteractionStore {
  const actions = schema.notificationInteractionActions;
  const identities = schema.notificationChannelIdentities;
  const linkRequests = schema.notificationChannelLinkRequests;
  const replays = schema.notificationInteractionReplays;

  return {
    async createActions({
      actionId,
      params,
      strategyQualifiedId,
      recipients,
      expiresAt,
    }) {
      const handles = new Map<string, string>();
      if (recipients.length === 0) return handles;
      const rows = await db
        .insert(actions)
        .values(
          recipients.map((r) => ({
            actionId,
            params,
            strategyQualifiedId,
            recipientUserId: r.userId,
            notificationId: r.notificationId,
            expiresAt,
          })),
        )
        .returning({ id: actions.id, userId: actions.recipientUserId });
      for (const row of rows) handles.set(row.userId, row.id);
      return handles;
    },

    async getAction({ id }) {
      const [row] = await db
        .select()
        .from(actions)
        .where(eq(actions.id, id))
        .limit(1);
      return row
        ? {
            id: row.id,
            actionId: row.actionId,
            params: row.params,
            strategyQualifiedId: row.strategyQualifiedId,
            recipientUserId: row.recipientUserId,
            expiresAt: row.expiresAt,
          }
        : undefined;
    },

    async recordReplay({ replayKey, expiresAt }) {
      const inserted = await db
        .insert(replays)
        .values({ replayKey, expiresAt })
        .onConflictDoNothing()
        .returning({ key: replays.replayKey });
      return inserted.length > 0;
    },

    async findIdentity({ strategyQualifiedId, externalUserId }) {
      const [row] = await db
        .select()
        .from(identities)
        .where(
          and(
            eq(identities.strategyQualifiedId, strategyQualifiedId),
            eq(identities.externalUserId, externalUserId),
          ),
        )
        .limit(1);
      return row;
    },

    async listIdentities({ userId }) {
      return db.select().from(identities).where(eq(identities.userId, userId));
    },

    async linkIdentity({
      strategyQualifiedId,
      externalUserId,
      userId,
      displayName,
    }) {
      const existing = await this.findIdentity({
        strategyQualifiedId,
        externalUserId,
      });
      if (existing && existing.userId !== userId) {
        return { ok: false, reason: "linked-to-other-user" };
      }
      await db
        .insert(identities)
        .values({ strategyQualifiedId, externalUserId, userId, displayName })
        .onConflictDoUpdate({
          target: [identities.strategyQualifiedId, identities.externalUserId],
          set: { displayName, linkedAt: new Date() },
          // Never rewrite the owner: a concurrent link by another user loses.
          setWhere: eq(identities.userId, userId),
        });
      return { ok: true };
    },

    async unlinkIdentity({ userId, strategyQualifiedId, externalUserId }) {
      await db
        .delete(identities)
        .where(
          and(
            eq(identities.userId, userId),
            eq(identities.strategyQualifiedId, strategyQualifiedId),
            eq(identities.externalUserId, externalUserId),
          ),
        );
    },

    async deleteIdentitiesOfUser({ userId }) {
      await db.delete(identities).where(eq(identities.userId, userId));
      await db
        .delete(actions)
        .where(eq(actions.recipientUserId, userId));
    },

    async createLinkRequest({
      strategyQualifiedId,
      externalUserId,
      displayName,
      expiresAt,
    }) {
      const [row] = await db
        .insert(linkRequests)
        .values({ strategyQualifiedId, externalUserId, displayName, expiresAt })
        .returning({ id: linkRequests.id });
      if (!row) throw new Error("Failed to create channel link request");
      return row.id;
    },

    async getLinkRequest({ id }) {
      const [row] = await db
        .select()
        .from(linkRequests)
        .where(eq(linkRequests.id, id))
        .limit(1);
      return row;
    },

    async deleteLinkRequest({ id }) {
      await db.delete(linkRequests).where(inArray(linkRequests.id, [id]));
    },

    async pruneExpired({ now }) {
      await Promise.all([
        db.delete(actions).where(lt(actions.expiresAt, now)),
        db.delete(linkRequests).where(lt(linkRequests.expiresAt, now)),
        db.delete(replays).where(lt(replays.expiresAt, now)),
      ]);
    },
  };
}
