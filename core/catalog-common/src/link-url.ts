import { z } from "zod";

/**
 * URL schemes that execute script or embed inline content when used as an
 * anchor `href`. Stored link URLs are rendered as clickable links on detail
 * pages, so these are refused at the API boundary.
 */
const DANGEROUS_LINK_PROTOCOLS = new Set(["javascript:", "data:", "vbscript:"]);

/**
 * Whether `raw` parses as a URL whose scheme is safe to use as a link target.
 * Uses the WHATWG parser (the same one browsers use for `href`), so case
 * tricks and embedded tabs/newlines (`JaVa\tScRiPt:`) are normalized before the
 * scheme check. Any other scheme in use today (http, https, mailto, tel, ...)
 * stays accepted.
 */
export function isSafeLinkUrl(raw: string): boolean {
  try {
    return !DANGEROUS_LINK_PROTOCOLS.has(new URL(raw).protocol);
  } catch {
    return false;
  }
}

/**
 * Schema for a user-supplied hot-link URL (system / incident / maintenance
 * links): a valid URL that is not a `javascript:` / `data:` / `vbscript:` URL.
 */
export const linkUrlSchema = z
  .string()
  .max(2000)
  .url("Must be a valid URL")
  .refine(isSafeLinkUrl, {
    message: "javascript:, data: and vbscript: URLs are not allowed",
  });

/**
 * Render-side counterpart of {@link linkUrlSchema}: the re-serialized URL when
 * it is safe to use as an anchor `href`, otherwise `undefined` (render the link
 * as inert text). Guards values stored before the schema refused dangerous
 * schemes. Returning `URL.toString()` (not the raw input) hands the DOM a
 * freshly serialized value.
 */
export function safeLinkHref(raw: string): string | undefined {
  try {
    const parsed = new URL(raw);
    return DANGEROUS_LINK_PROTOCOLS.has(parsed.protocol)
      ? undefined
      : parsed.toString();
  } catch {
    return undefined;
  }
}
