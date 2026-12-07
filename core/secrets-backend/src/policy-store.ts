import { eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";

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
  }): Promise<void>;
  /** Stamp Checkstack's rotation record. */
  recordRotation(input: { name: string; at: Date }): Promise<void>;
  /** Forget a deleted secret's policy. */
  delete(input: { name: string }): Promise<void>;
}

export function createSecretPolicyStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): SecretPolicyStore {
  const t = schema.secretPolicy;
  return {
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
    async setRotateEveryDays({ name, rotateEveryDays }) {
      const now = new Date();
      await db
        .insert(t)
        .values({ name, rotateEveryDays, updatedAt: now })
        .onConflictDoUpdate({
          target: t.name,
          set: { rotateEveryDays, updatedAt: now },
        });
    },
    async recordRotation({ name, at }) {
      await db
        .insert(t)
        .values({ name, rotatedAt: at, updatedAt: at })
        .onConflictDoUpdate({
          target: t.name,
          set: { rotatedAt: at, updatedAt: at },
        });
    },
    async delete({ name }) {
      await db.delete(t).where(eq(t.name, name));
    },
  };
}
