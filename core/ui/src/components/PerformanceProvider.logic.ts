/**
 * localStorage key caching the user's "Reduce motion" preference ("true" |
 * "false"). The server (theme plugin `getUiPreferences`) is the source of
 * truth for signed-in users; this cache only avoids a flash of animation on
 * first paint and serves anonymous visitors. The key keeps its historical
 * "low-power" name so existing values carry over.
 */
export const REDUCE_MOTION_STORAGE_KEY = "checkstack-low-power";

/** The OS-level media query that also turns reduced motion on. */
export const REDUCED_MOTION_MEDIA_QUERY = "(prefers-reduced-motion: reduce)";

/**
 * Parse a cached reduce-motion value. Returns `undefined` when nothing (or
 * something malformed) is stored, so callers can tell "never set" from
 * "explicitly off".
 */
export const parseStoredReduceMotion = ({
  value,
}: {
  value: string | null | undefined;
}): boolean | undefined => {
  if (value === "true") return true;
  if (value === "false") return false;
  return undefined;
};

/**
 * Whether expensive visual effects must be disabled: when the user turned on
 * "Reduce motion" OR the operating system asks for reduced motion.
 */
export const resolveIsLowPower = ({
  reduceMotion,
  prefersReducedMotion,
}: {
  reduceMotion: boolean;
  prefersReducedMotion: boolean;
}): boolean => reduceMotion || prefersReducedMotion;
