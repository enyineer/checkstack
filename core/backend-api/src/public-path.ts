import { corePlugin } from "@checkstack/common";
import { createExtensionPoint } from "./extension-point";

/**
 * A same-origin URL path prefix that belongs to a public surface owned by a
 * plugin - e.g. a published status page at `/statuspage/view/:slug`.
 *
 * The platform surfaces every registered prefix to the frontend via
 * `/api/config` (and the inlined boot blob) so the SPA entry can load the LEAN
 * public bundle for these paths instead of booting the full admin app. The
 * platform never interprets the prefix; this keeps the dependency direction
 * correct (the platform DEFINES the contract, the owning plugin SUPPLIES the
 * prefix). It is the same-origin counterpart to the custom-domain
 * {@link PublicHostResolver}.
 */
export interface PublicPathExtensionPoint {
  /**
   * Declare a path prefix (e.g. `/statuspage/view`) whose pages are public and
   * must render via the lean public bundle. A request whose pathname equals the
   * prefix or starts with `${prefix}/` is treated as public.
   */
  register(def: { pathPrefix: string }): void;
  /**
   * Let other sites show the pages under this prefix in a frame. Every other
   * page refuses framing. Only for a surface made to be embedded or left on a
   * screen, where a click can change nothing.
   */
  allowFraming(def: { pathPrefix: string }): void;
}

/**
 * Declare a same-origin path prefix whose pages are public and render through
 * the lean public bundle.
 */
export const publicPathExtensionPoint =
  createExtensionPoint<PublicPathExtensionPoint>({
    plugin: corePlugin,
    id: "publicPath",
    contributions: {
      register: { ids: "given", idAt: "pathPrefix" },
      allowFraming: { ids: "given", idAt: "pathPrefix" },
    },
    description: "Declare a same-origin path prefix whose pages are public and render through the lean public bundle.",
    since: "1.0.0",
  });
