/** The health of each phone provider in Postgres: every pod reads and writes one row. */
import { eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import { HEALTHY_STATE, type ProviderHealthState } from "./provider-health";
import { providerHealth } from "./schema";
import type * as schema from "./schema";

export interface ProviderHealthStore {
  read(args: { providerId: string }): Promise<ProviderHealthState>;
  /** Change one provider's state under a row lock, so observations apply in turn. */
  update<T>(args: {
    providerId: string;
    change: (state: ProviderHealthState) => { state: ProviderHealthState; result: T };
  }): Promise<T>;
}

type Db = SafeDatabase<typeof schema>;

const toState = ({
  providerId: _providerId,
  updatedAt: _updatedAt,
  ...state
}: typeof providerHealth.$inferSelect): ProviderHealthState => state;

export function createProviderHealthStore({
  db,
}: {
  db: Db;
}): ProviderHealthStore {
  return {
    async read({ providerId }) {
      const [row] = await db
        .select()
        .from(providerHealth)
        .where(eq(providerHealth.providerId, providerId));
      return row ? toState(row) : HEALTHY_STATE;
    },
    update({ providerId, change }) {
      return db.transaction(async (tx) => {
        await tx
          .insert(providerHealth)
          .values({ providerId })
          .onConflictDoNothing();
        const [row] = await tx
          .select()
          .from(providerHealth)
          .where(eq(providerHealth.providerId, providerId))
          .for("update");
        const { state, result } = change(row ? toState(row) : HEALTHY_STATE);
        await tx
          .update(providerHealth)
          .set({ ...state, updatedAt: new Date() })
          .where(eq(providerHealth.providerId, providerId));
        return result;
      });
    },
  };
}
