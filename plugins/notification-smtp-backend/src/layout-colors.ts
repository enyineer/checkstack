import { EMAIL_COLORS } from "@checkstack/backend-api";

/** Default CTA colour for SMTP emails: Porcelain ink (one filled ink button). */
export const DEFAULT_PRIMARY_COLOR: string = EMAIL_COLORS.ink;

/**
 * The pre-Porcelain schema default. Installs that saved the layout settings
 * without changing the colour stored this value, so it is treated as "not
 * customised" and falls back to ink instead of keeping the old blue button.
 */
export const LEGACY_DEFAULT_PRIMARY_COLOR = "#3b82f6";

/**
 * Resolve the stored primary colour for the email layout. Returns `undefined`
 * (= the layout's ink default) when unset or still the legacy default; an
 * admin's own brand colour is passed through untouched.
 */
export function resolvePrimaryColor({
  primaryColor,
}: {
  primaryColor?: string;
}): string | undefined {
  if (!primaryColor) return undefined;
  if (primaryColor.toLowerCase() === LEGACY_DEFAULT_PRIMARY_COLOR) {
    return undefined;
  }
  return primaryColor;
}
