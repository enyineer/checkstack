import { z } from "zod";

/**
 * Layout density. `comfortable` (default) keeps generous spacing and large
 * numbers; `compact` fits roughly 30% more rows per screen.
 */
export const UiDensitySchema = z.enum(["comfortable", "compact"]);
export type UiDensity = z.infer<typeof UiDensitySchema>;

/**
 * Per-user interface preferences, stored on the server so they follow the user
 * across browsers and devices. The theme (light / dark / system) is a separate
 * preference served by `getTheme` / `setTheme`.
 */
export const UiPreferencesSchema = z.object({
  density: UiDensitySchema.describe(
    "Layout density: comfortable (default, more spacing) or compact (more rows per screen).",
  ),
  reduceMotion: z
    .boolean()
    .describe(
      "When true, animations, blurs and transitions are turned off. The operating system's reduced-motion setting turns them off too, regardless of this value.",
    ),
});
export type UiPreferences = z.infer<typeof UiPreferencesSchema>;

/** Partial update: only the given fields change, the rest keep their value. */
export const UiPreferencesUpdateSchema = UiPreferencesSchema.partial().refine(
  (value) => value.density !== undefined || value.reduceMotion !== undefined,
  { message: "Provide at least one of density or reduceMotion." },
);
export type UiPreferencesUpdate = z.infer<typeof UiPreferencesUpdateSchema>;

export const GetUiPreferencesOutputSchema = UiPreferencesSchema.extend({
  saved: z
    .boolean()
    .describe(
      "True when the user has saved preferences; false means the defaults are returned.",
    ),
});
export type GetUiPreferencesOutput = z.infer<
  typeof GetUiPreferencesOutputSchema
>;

export const DEFAULT_UI_PREFERENCES: UiPreferences = {
  density: "comfortable",
  reduceMotion: false,
};

/**
 * Resolve the stored (nullable) columns into the API shape. A column that was
 * never written is `null` and falls back to its default; a malformed stored
 * density also falls back rather than failing the read.
 */
export const resolveStoredUiPreferences = ({
  density,
  reduceMotion,
}: {
  density: string | null | undefined;
  reduceMotion: boolean | null | undefined;
}): GetUiPreferencesOutput => {
  const parsedDensity = UiDensitySchema.safeParse(density);
  return {
    density: parsedDensity.success
      ? parsedDensity.data
      : DEFAULT_UI_PREFERENCES.density,
    reduceMotion: reduceMotion ?? DEFAULT_UI_PREFERENCES.reduceMotion,
    saved:
      (density !== null && density !== undefined) ||
      (reduceMotion !== null && reduceMotion !== undefined),
  };
};
