import { z } from "zod";
import { TriageScopeSchema, type TriageScope } from "./schemas";

/**
 * A Home view id as the `HomeViewSlot` registers it (`triage`, `dashboard`).
 * Lowercase letters, digits and dashes; the server does not know which views
 * are installed, so an id that no longer exists is simply ignored by Home.
 */
export const HomeViewIdSchema = z
  .string()
  .max(32)
  .regex(/^[a-z][a-z0-9-]{0,31}$/, "A lowercase view id such as triage.")
  .describe(
    "Id of a Home view: triage (the queue of problems) or dashboard (the configurable home dashboard).",
  );

/**
 * The signed-in user's Home preferences, stored on the server so they follow
 * the user across browsers and devices. `null` means "never chosen": Home then
 * shows its default view and the server picks the scope.
 */
export const HomePreferencesSchema = z.object({
  view: HomeViewIdSchema.nullable().describe(
    "The Home view the user chose (triage or dashboard), or null when none was chosen yet.",
  ),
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

/** Partial update: only the given fields change, the rest keep their value. */
export const SetHomePreferencesInputSchema = z
  .object({
    view: HomeViewIdSchema.optional(),
    scope: TriageScopeSchema.optional(),
  })
  .refine((value) => value.view !== undefined || value.scope !== undefined, {
    message: "Provide at least one of view or scope.",
  });
export type SetHomePreferencesInput = z.infer<
  typeof SetHomePreferencesInputSchema
>;

/**
 * Resolve the stored (nullable) columns into the API shape. A malformed stored
 * value reads as "not chosen" rather than failing the read.
 */
export function resolveStoredHomePreferences({
  view,
  scope,
}: {
  view: string | null | undefined;
  scope: string | null | undefined;
}): GetHomePreferencesOutput {
  const parsedView = HomeViewIdSchema.safeParse(view);
  const parsedScope = TriageScopeSchema.safeParse(scope);
  const resolvedView = parsedView.success ? parsedView.data : null;
  const resolvedScope = parsedScope.success ? parsedScope.data : null;
  return {
    view: resolvedView,
    scope: resolvedScope,
    saved: resolvedView !== null || resolvedScope !== null,
  };
}

// ─── Client-side reconciliation (pure; used by the shell and triage-frontend) ──

/** Pre-server localStorage keys (per browser), read once for the import. */
export const LEGACY_HOME_VIEW_STORAGE_KEY = "checkstack.home.view";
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

/** A view id from an untrusted string (URL, storage), or undefined. */
export function parseHomeView({
  value,
}: {
  value: string | null | undefined;
}): string | undefined {
  const parsed = HomeViewIdSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/**
 * The preferences to show for THIS visit: a valid `?view=` / `?scope=` wins
 * over the saved value, and never changes what is saved (shareable links).
 * `undefined` = no choice: the first view / the server's default scope.
 */
export function resolveEffectiveHomePreferences({
  saved,
  urlView,
  urlScope,
}: {
  saved: Pick<HomePreferences, "view" | "scope"> | undefined;
  urlView: string | null | undefined;
  urlScope: string | null | undefined;
}): { view: string | undefined; scope: TriageScope | undefined } {
  return {
    view: parseHomeView({ value: urlView }) ?? saved?.view ?? undefined,
    scope: parseHomeScope({ value: urlScope }) ?? saved?.scope ?? undefined,
  };
}

/**
 * Decide whether to import this browser's legacy localStorage choices once.
 * Only when the server has nothing saved and this browser has not imported
 * yet; only values that parse are sent. `undefined` = nothing to import.
 */
export function planHomePreferencesImport({
  server,
  legacyView,
  legacyScope,
  alreadyImported,
}: {
  server: Pick<GetHomePreferencesOutput, "saved">;
  legacyView: string | null | undefined;
  legacyScope: string | null | undefined;
  alreadyImported: boolean;
}): SetHomePreferencesInput | undefined {
  if (server.saved || alreadyImported) return undefined;
  const view = parseHomeView({ value: legacyView });
  const scope = parseHomeScope({ value: legacyScope });
  if (view === undefined && scope === undefined) return undefined;
  return {
    ...(view === undefined ? {} : { view }),
    ...(scope === undefined ? {} : { scope }),
  };
}
