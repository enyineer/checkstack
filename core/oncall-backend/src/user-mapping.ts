import { and, eq, inArray } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  matchExternalUsers,
  type ExternalUserMatch,
  type ExternalUserRef,
} from "@checkstack/oncall-backend-api";
import type { VerifiedEmailIndex } from "./verified-emails";
import * as schema from "./schema";

/** The connection a schedule reads through; part of every manual mapping's key. */
export interface MappingScope {
  providerId: string;
  /** Integration connection id, or null for a provider without one. */
  connectionRef: string | null;
}

/** An external person as shown to the admin who maps them. */
export interface ExternalPerson {
  externalId: string;
  name: string | null;
  email: string | null;
  /** The Checkstack user they resolve to, or null while unmapped. */
  userId: string | null;
  /** How they were matched; null while unmapped. */
  source: ExternalUserMatch["source"] | null;
}

const scopeKey = ({ connectionRef }: MappingScope): string =>
  connectionRef ?? "";

/** Manual external-user mappings (the table) and the combined resolution. */
export class ExternalUserMappings {
  constructor(
    private readonly db: SafeDatabase<typeof schema>,
    private readonly loadVerifiedEmails: () => Promise<VerifiedEmailIndex>,
  ) {}

  /** External id to Checkstack user id, the admin's manual mappings in a scope. */
  async manualMappings({
    scope,
  }: {
    scope: MappingScope;
  }): Promise<Map<string, string>> {
    const rows = await this.db
      .select({
        externalId: schema.externalUserMappings.externalId,
        userId: schema.externalUserMappings.userId,
      })
      .from(schema.externalUserMappings)
      .where(
        and(
          eq(schema.externalUserMappings.providerId, scope.providerId),
          eq(schema.externalUserMappings.connectionRef, scopeKey(scope)),
        ),
      );
    return new Map(rows.map((r) => [r.externalId, r.userId]));
  }

  /** Match people: a manual mapping first, then the verified email. */
  async resolve({
    scope,
    refs,
  }: {
    scope: MappingScope;
    refs: ReadonlyArray<ExternalUserRef>;
  }): Promise<Map<string, ExternalUserMatch>> {
    if (refs.length === 0) return new Map();
    const [manual, verifiedEmails] = await Promise.all([
      this.manualMappings({ scope }),
      this.loadVerifiedEmails(),
    ]);
    return matchExternalUsers({ refs, verifiedEmails, manual });
  }

  /** The people with how each resolves, unmapped first, for the admin's list. */
  async describePeople({
    scope,
    refs,
  }: {
    scope: MappingScope;
    refs: ReadonlyArray<ExternalUserRef>;
  }): Promise<ExternalPerson[]> {
    const unique = [...new Map(refs.map((r) => [r.externalId, r])).values()];
    const matches = await this.resolve({ scope, refs: unique });
    return unique
      .map((ref) => {
        const match = matches.get(ref.externalId);
        return {
          externalId: ref.externalId,
          name: ref.name,
          email: ref.email,
          userId: match?.userId ?? null,
          source: match?.source ?? null,
        };
      })
      .toSorted(
        (a, b) =>
          Number(a.userId !== null) - Number(b.userId !== null) ||
          (a.name ?? "").localeCompare(b.name ?? "") ||
          a.externalId.localeCompare(b.externalId),
      );
  }

  /** Map a person to a user (replacing an earlier mapping), or clear it. */
  async setMapping({
    scope,
    externalId,
    externalName,
    userId,
  }: {
    scope: MappingScope;
    externalId: string;
    /** `undefined` keeps the stored name (none for a new mapping). */
    externalName?: string | null;
    userId: string | null;
  }): Promise<void> {
    const where = and(
      eq(schema.externalUserMappings.providerId, scope.providerId),
      eq(schema.externalUserMappings.connectionRef, scopeKey(scope)),
      eq(schema.externalUserMappings.externalId, externalId),
    );
    if (userId === null) {
      await this.db.delete(schema.externalUserMappings).where(where);
      return;
    }
    await this.db
      .insert(schema.externalUserMappings)
      .values({
        id: crypto.randomUUID(),
        providerId: scope.providerId,
        connectionRef: scopeKey(scope),
        externalId,
        externalName,
        userId,
      })
      .onConflictDoUpdate({
        target: [
          schema.externalUserMappings.providerId,
          schema.externalUserMappings.connectionRef,
          schema.externalUserMappings.externalId,
        ],
        set: { userId, externalName },
      });
  }

  /** A deleted user leaves no mapping behind. */
  async removeUser({ userId }: { userId: string }): Promise<void> {
    await this.db
      .delete(schema.externalUserMappings)
      .where(inArray(schema.externalUserMappings.userId, [userId]));
  }
}
