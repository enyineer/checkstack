import { implement } from "@orpc/server";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  type RpcContext,
  type RealUser,
} from "@checkstack/backend-api";
import {
  resolveStoredUiPreferences,
  themeContract,
  type UiPreferencesUpdate,
} from "@checkstack/theme-common";
import * as schema from "./schema";
import { eq } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";

/**
 * The column changes for a partial preferences update: only the fields the
 * caller passed, plus the touched timestamp. A field left out is never
 * written, so it keeps its stored value (or stays NULL = default).
 */
export const buildUiPreferencesChanges = ({
  update,
  now = new Date(),
}: {
  update: UiPreferencesUpdate;
  now?: Date;
}): {
  density?: string;
  reduceMotion?: boolean;
  updatedAt: Date;
} => {
  const changes: { density?: string; reduceMotion?: boolean; updatedAt: Date } =
    { updatedAt: now };
  if (update.density !== undefined) changes.density = update.density;
  if (update.reduceMotion !== undefined) {
    changes.reduceMotion = update.reduceMotion;
  }
  return changes;
};

/**
 * Creates the theme router using contract-based implementation.
 *
 * Auth is automatically enforced via autoAuthMiddleware based on
 * the contract's meta.userType (both endpoints are userType: "user").
 */
export const createThemeRouter = (db: SafeDatabase<typeof schema>) => {
  // Create contract implementer with context type AND auto auth middleware
  const os = implement(themeContract)
    .$context<RpcContext>()
    .use(correlationMiddleware)
    .use(autoAuthMiddleware);

  return os.router({
    getTheme: os.getTheme.handler(async ({ context }) => {
      // context.user is guaranteed to be RealUser by contract meta
      const userId = (context.user as RealUser).id;

      // Query user theme preference
      const preferences = await db
        .select({ theme: schema.userThemePreference.theme })
        .from(schema.userThemePreference)
        .where(eq(schema.userThemePreference.userId, userId))
        .limit(1);

      // Return preference or default to 'system'
      const theme = preferences[0]?.theme || "system";
      return { theme: theme as "light" | "dark" | "system" };
    }),

    setTheme: os.setTheme.handler(async ({ input, context }) => {
      // context.user is guaranteed to be RealUser by contract meta
      const userId = (context.user as RealUser).id;
      const { theme } = input;

      // Upsert theme preference
      await db
        .insert(schema.userThemePreference)
        .values([
          {
            userId,
            theme,
            updatedAt: new Date(),
          },
        ])
        .onConflictDoUpdate({
          target: [schema.userThemePreference.userId],
          set: {
            theme,
            updatedAt: new Date(),
          },
        });
    }),

    getUiPreferences: os.getUiPreferences.handler(async ({ context }) => {
      const userId = (context.user as RealUser).id;

      const rows = await db
        .select({
          density: schema.userThemePreference.density,
          reduceMotion: schema.userThemePreference.reduceMotion,
        })
        .from(schema.userThemePreference)
        .where(eq(schema.userThemePreference.userId, userId))
        .limit(1);

      return resolveStoredUiPreferences({
        density: rows[0]?.density,
        reduceMotion: rows[0]?.reduceMotion,
      });
    }),

    setUiPreferences: os.setUiPreferences.handler(
      async ({ input, context }) => {
        const userId = (context.user as RealUser).id;
        const changes = buildUiPreferencesChanges({ update: input });

        // Upsert only the given fields; on insert the theme column falls back
        // to its 'system' default, and an unset preference column stays NULL.
        const rows = await db
          .insert(schema.userThemePreference)
          .values([{ userId, ...changes }])
          .onConflictDoUpdate({
            target: [schema.userThemePreference.userId],
            set: changes,
          })
          .returning({
            density: schema.userThemePreference.density,
            reduceMotion: schema.userThemePreference.reduceMotion,
          });

        return resolveStoredUiPreferences({
          density: rows[0]?.density ?? input.density,
          reduceMotion: rows[0]?.reduceMotion ?? input.reduceMotion,
        });
      },
    ),
  });
};

export type ThemeRouter = ReturnType<typeof createThemeRouter>;
