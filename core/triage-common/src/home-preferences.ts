import { z } from "zod";
import { TriageScopeSchema, type TriageScope } from "./schemas";

/**
 * The signed-in user's Home preferences, stored on the server so they follow
 * the user across browsers and devices. `null` means "never chosen": the
 * server then picks the scope.
 */
export const HomePreferencesSchema = z.object({
  scope: TriageScopeSchema.nullable().describe(
    "The triage scope the user chose: starred, teams (My teams) or all. Null when none was chosen yet, then the default applies.",
  ),
});
export type HomePreferences = z.infer<typeof HomePreferencesSchema>;

export const GetHomePreferencesOutputSchema = HomePreferencesSchema.extend({
  saved: z
    .boolean()
    .describe(
      "True when the user has saved a Home preference; false means nothing was chosen yet.",
    ),
});
export type GetHomePreferencesOutput = z.infer<
  typeof GetHomePreferencesOutputSchema
>;

/** The new value of the user's Home preferences. */
export const SetHomePreferencesInputSchema = z.object({
  scope: TriageScopeSchema,
});
export type SetHomePreferencesInput = z.infer<
  typeof SetHomePreferencesInputSchema
>;

/**
 * Resolve the stored (nullable) column into the API shape. A malformed stored
 * value reads as "not chosen" rather than failing the read.
 */
export function resolveStoredHomePreferences({
  scope,
}: {
  scope: string | null | undefined;
}): GetHomePreferencesOutput {
  const parsedScope = TriageScopeSchema.safeParse(scope);
  const resolvedScope = parsedScope.success ? parsedScope.data : null;
  return { scope: resolvedScope, saved: resolvedScope !== null };
}

// ─── Client-side reconciliation (pure; used by triage-frontend) ──────────────

/** Pre-server localStorage key (per browser), read once for the import. */
export const LEGACY_HOME_SCOPE_STORAGE_KEY = "checkstack.home.scope";

/**
 * localStorage flag set once this browser's legacy values have been reconciled
 * with the server. After that the server is the only source of truth, so a
 * legacy value is never imported again (e.g. into another user's account on a
 * shared browser).
 */
export const HOME_PREFERENCES_IMPORTED_KEY =
  "checkstack.home.preferences-imported";

/** A scope from an untrusted string (URL, storage), or undefined. */
export function parseHomeScope({
  value,
}: {
  value: string | null | undefined;
}): TriageScope | undefined {
  const parsed = TriageScopeSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/**
 * The scope to show for THIS visit: a valid `?scope=` wins over the saved
 * value, and never changes what is saved (shareable links). `undefined` = no
 * choice: the server's default scope.
 */
export function resolveEffectiveHomePreferences({
  saved,
  urlScope,
}: {
  saved: Pick<HomePreferences, "scope"> | undefined;
  urlScope: string | null | undefined;
}): { scope: TriageScope | undefined } {
  return {
    scope: parseHomeScope({ value: urlScope }) ?? saved?.scope ?? undefined,
  };
}

/**
 * Decide whether to import this browser's legacy localStorage scope once.
 * Only when the server has nothing saved and this browser has not imported
 * yet; only a value that parses is sent. `undefined` = nothing to import.
 */
export function planHomePreferencesImport({
  server,
  legacyScope,
  alreadyImported,
}: {
  server: Pick<GetHomePreferencesOutput, "saved">;
  legacyScope: string | null | undefined;
  alreadyImported: boolean;
}): SetHomePreferencesInput | undefined {
  if (server.saved || alreadyImported) return undefined;
  const scope = parseHomeScope({ value: legacyScope });
  return scope === undefined ? undefined : { scope };
}
