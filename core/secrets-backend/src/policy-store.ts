import { eq } from "drizzle-orm";
import type {
  SafeDatabase,
  ScopedQueryRunner,
  ScopedTransaction,
} from "@checkstack/backend-api";
import * as schema from "./schema";

/** A transaction handle on the secrets plugin's schema. */
export type SecretsTransaction = ScopedTransaction<typeof schema>;

export interface SecretPolicyRecord {
  name: string;
  rotateEveryDays: number | null;
  rotatedAt: Date | null;
}

/**
 * Shared-DB store for per-secret rotation policy and Checkstack's own
 * rotation record (`secret_policy`). Every read goes to Postgres, so all pods
 * agree (state-and-scale); no pod-local cache.
 */
export interface SecretPolicyStore {
  list(): Promise<SecretPolicyRecord[]>;
  get(input: { name: string }): Promise<SecretPolicyRecord | undefined>;
  /** Set (or clear with null) the rotation interval. Keeps `rotatedAt`. */
  setRotateEveryDays(input: {
    name: string;
    rotateEveryDays: number | null;
    /** Run on this transaction (so a lifecycle event commits with the row). */
    tx?: SecretsTransaction;
  }): Promise<void>;
  /** Stamp Checkstack's rotation record. */
  recordRotation(input: {
    name: string;
    at: Date;
    tx?: SecretsTransaction;
  }): Promise<void>;
  /** Forget a deleted secret's policy. */
  delete(input: { name: string; tx?: SecretsTransaction }): Promise<void>;
  /**
   * Run `run` in ONE database transaction: the policy-row write and the
   * `core.resource.*` outbox event are recorded through the same `tx`, so
   * they commit or roll back together.
   */
  transaction<T>(run: (tx: SecretsTransaction) => Promise<T>): Promise<T>;
}

export function createSecretPolicyStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): SecretPolicyStore {
  const t = schema.secretPolicy;
  const runner = (tx?: SecretsTransaction): ScopedQueryRunner<typeof schema> =>
    tx ?? db;
  return {
    async transaction(run) {
      return db.transaction((tx) => run(tx));
    },
    async list() {
      return db
        .select({
          name: t.name,
          rotateEveryDays: t.rotateEveryDays,
          rotatedAt: t.rotatedAt,
        })
        .from(t);
    },
    async get({ name }) {
      const rows = await db
        .select({
          name: t.name,
          rotateEveryDays: t.rotateEveryDays,
          rotatedAt: t.rotatedAt,
        })
        .from(t)
        .where(eq(t.name, name))
        .limit(1);
      return rows[0];
    },
    async setRotateEveryDays({ name, rotateEveryDays, tx }) {
      const now = new Date();
      await runner(tx)
        .insert(t)
        .values({ name, rotateEveryDays, updatedAt: now })
        .onConflictDoUpdate({
          target: t.name,
          set: { rotateEveryDays, updatedAt: now },
        });
    },
    async recordRotation({ name, at, tx }) {
      await runner(tx)
        .insert(t)
        .values({ name, rotatedAt: at, updatedAt: at })
        .onConflictDoUpdate({
          target: t.name,
          set: { rotatedAt: at, updatedAt: at },
        });
    },
    async delete({ name, tx }) {
      await runner(tx).delete(t).where(eq(t.name, name));
    },
  };
}
