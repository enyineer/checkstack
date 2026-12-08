import type { StatusKind } from "@checkstack/common";

/**
 * Access-status presentation logic for the API docs browser.
 *
 * Endpoint access is encoded on SECURITY semantics with the Porcelain status
 * glyphs rather than an ad-hoc palette:
 *
 * - externally accessible (public / authenticated) -> `up`
 * - internal only (user / service)                 -> `degraded`
 * - unknown / unmapped                             -> `nodata`
 *
 * The same status feeds the access badge (glyph + word), the user-type icon
 * colour and the filter buttons, so the signal never rests on hue alone.
 */

export type AccessKind = Extract<StatusKind, "up" | "degraded" | "nodata">;

/**
 * Map an endpoint's `userType` to its access status.
 *
 * `public` and `authenticated` are reachable with an application token, so they
 * read as `up`. `user` and `service` are internal-only, so they read as
 * `degraded`. Anything else (including `undefined`) reads as `nodata`.
 */
export function accessKindForUserType(userType?: string): AccessKind {
  switch (userType) {
    case "public":
    case "authenticated": {
      return "up";
    }
    case "user":
    case "service": {
      return "degraded";
    }
    default: {
      return "nodata";
    }
  }
}

/**
 * Whether an endpoint is reachable via external application tokens.
 */
export function isExternallyAccessible(userType?: string): boolean {
  return userType === "authenticated" || userType === "public";
}
