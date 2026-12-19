import { z } from "zod";

import { WIDGET_DATA_LIMITS } from "./limits";

/**
 * Link safety for the widget vocabulary.
 *
 * A widget's link and its DTO `openUrl` are rendered by a HOST frontend the
 * server does not control, so the server enforces a scheme ALLOW-LIST rather
 * than relying on the host to sanitise. `javascript:`, `data:`, `vbscript:`
 * and any other scheme are rejected before the value leaves Checkstack.
 */

/** The URL schemes a widget link may use. */
export const WIDGET_LINK_SCHEMES = ["https:", "http:", "mailto:"] as const;
export type WidgetLinkScheme = (typeof WIDGET_LINK_SCHEMES)[number];

/** Parse a URL, returning `undefined` instead of throwing on a malformed one. */
export function parseWidgetUrl({ url }: { url: string }): URL | undefined {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

/** Whether a URL uses an allowed absolute scheme (`https:`, `http:`, `mailto:`). */
export function isAllowedWidgetLink({ url }: { url: string }): boolean {
  const parsed = parseWidgetUrl({ url });
  if (parsed === undefined) return false;
  return (WIDGET_LINK_SCHEMES as readonly string[]).includes(parsed.protocol);
}

/**
 * Whether a value is a safe `openUrl` deep link: either an allowed absolute URL
 * or a root-relative path (`/checkstack/...`). A protocol-relative URL (`//...`)
 * is rejected because it inherits the host page's scheme, and so is `/\...`:
 * browsers normalize a backslash to `/` for special schemes, so `/\evil.com`
 * would otherwise resolve to the protocol-relative `//evil.com`.
 */
export function isAllowedWidgetOpenUrl({ url }: { url: string }): boolean {
  if (url.startsWith("//") || url.startsWith("/\\")) return false;
  if (url.startsWith("/")) return true;
  return isAllowedWidgetLink({ url });
}

/** A widget link (`href`): an absolute URL with an allowed scheme. */
export const widgetLinkUrlSchema = z
  .string()
  .min(1)
  .max(WIDGET_DATA_LIMITS.maxUrlLength)
  .refine((url) => isAllowedWidgetLink({ url }), {
    message: "Link must be an http(s) or mailto URL.",
  });

/** A widget `openUrl` deep link: an allowed absolute URL or a root-relative path. */
export const widgetOpenUrlSchema = z
  .string()
  .min(1)
  .max(WIDGET_DATA_LIMITS.maxUrlLength)
  .refine((url) => isAllowedWidgetOpenUrl({ url }), {
    message: "openUrl must be an http(s)/mailto URL or a root-relative path.",
  });
