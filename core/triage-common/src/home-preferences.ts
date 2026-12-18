import { z } from "zod";
import { TriageScopeSchema, type TriageScope } from "./schemas";

/**
 * The signed-in user's Home preferences, stored on the server so they follow
 * the user across browsers and devices. `null` means "never chosen": the
 * server then picks the scope.
 */
const HiddenSectionIdsSchema = z.array(z.string().min(1).max(100)).max(50);

export const HomePreferencesSchema = z.object({
  scope: TriageScopeSchema.nullable().describe(
    "The triage scope id the user chose (`all` or a contributed scope such as catalog.teams). Null when none was chosen yet, then the default applies.",
  ),
  hiddenSections: HiddenSectionIdsSchema.default([])
    .describe(
      "Ids of the lower-band Home sections the user hid with Customize home. The top band (verdict, problems) can never be hidden, so ids of top-band sections are ignored.",
    ),
  lastVisitAt: z
    .string()
    .nullable()
    .default(null)
    .describe(
      "ISO time Home was last opened by this user; null before the first visit. The Changed section compares against it (window capped at 24 hours).",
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

/**
 * Change the user's Home preferences. Every field is optional but at least one
 * must be given; a field left out keeps its stored value. The last visit is
 * not set here: `recordHomeVisit` stamps it on the server.
 */
export const SetHomePreferencesInputSchema = z
  .object({
    scope: TriageScopeSchema.optional(),
    hiddenSections: HiddenSectionIdsSchema.optional(),
  })
  .refine(
    (value) => value.scope !== undefined || value.hiddenSections !== undefined,
    { message: "Give at least one preference to change." },
  );
export type SetHomePreferencesInput = z.infer<
  typeof SetHomePreferencesInputSchema
>;

/** The previous visit, returned when the current one is recorded. */
export const RecordHomeVisitOutputSchema = z.object({
  previousVisitAt: z
    .string()
    .nullable()
    .describe("ISO time of the visit before this one; null on the first visit."),
});
export type RecordHomeVisitOutput = z.infer<typeof RecordHomeVisitOutputSchema>;

/** A visit closer than this to the stored one is the same visit (reload, back). */
export const HOME_VISIT_MIN_GAP_MS = 60_000;

/**
 * Decide what recording a Home visit does. The previous visit is always the
 * stored one (what sections compare against); the stored value only advances
 * when it is empty or at least {@link HOME_VISIT_MIN_GAP_MS} old, so a reload
 * or a quick back-and-forth neither shrinks the "since your last visit"
 * window to seconds nor causes a write per navigation.
 */
export function planHomeVisit({
  stored,
  now,
  minGapMs = HOME_VISIT_MIN_GAP_MS,
}: {
  stored: string | null;
  now: Date;
  minGapMs?: number;
}): { previousVisitAt: string | null; nextVisitAt: string | null } {
  const storedMs = stored === null ? Number.NaN : Date.parse(stored);
  const previousVisitAt = Number.isNaN(storedMs) ? null : stored;
  const stale =
    Number.isNaN(storedMs) || now.getTime() - storedMs >= minGapMs;
  return { previousVisitAt, nextVisitAt: stale ? now.toISOString() : null };
}

/**
 * Resolve the stored columns into the API shape. A malformed stored scope
 * reads as "not chosen"; a malformed hidden list or visit time reads as empty.
 */
export function resolveStoredHomePreferences({
  scope,
  hiddenSections,
  lastVisitAt,
}: {
  scope?: string | null;
  hiddenSections?: unknown;
  lastVisitAt?: Date | string | null;
}): GetHomePreferencesOutput {
  const parsedScope = TriageScopeSchema.safeParse(scope);
  const resolvedScope = parsedScope.success ? parsedScope.data : null;
  const parsedHidden =
    HiddenSectionIdsSchema.safeParse(hiddenSections ?? []);
  const visitMs =
    lastVisitAt === null || lastVisitAt === undefined
      ? Number.NaN
      : new Date(lastVisitAt).getTime();
  return {
    scope: resolvedScope,
    hiddenSections: parsedHidden.success ? parsedHidden.data : [],
    lastVisitAt: Number.isNaN(visitMs) ? null : new Date(visitMs).toISOString(),
    saved: resolvedScope !== null,
  };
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
