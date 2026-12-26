/**
 * Lucide icon name type and Zod schema.
 * This type is derived from the 'lucide-react' package icons export.
 * Uses type-only import to avoid React runtime dependency on the backend.
 *
 * Icon names are PascalCase (e.g., 'CircleExclamationPoint', 'HeartPulse', 'Users')
 */
import type { icons } from "lucide-react";
import { z } from "zod";

/**
 * Valid Lucide icon names (PascalCase).
 * @example "CircleExclamationPoint", "Settings", "Users"
 */
export type LucideIconName = keyof typeof icons;

/**
 * Brand icon names that lucide-react v1 removed (all brand marks were dropped
 * for trademark reasons) but that we still support as data-driven icon names.
 * The frontend's `DynamicIcon` resolves these to vendored brand SVGs in
 * `@checkstack/ui`. Keep this in sync with the `brandIcons` map there.
 */
export type BrandIconName = "Github" | "Gitlab";

/**
 * Any icon name accepted across the platform: a lucide icon or a vendored
 * brand icon.
 * @example "CircleExclamationPoint", "Settings", "Github"
 */
export type IconName = LucideIconName | BrandIconName;

/**
 * Zod schema for {@link IconName}.
 * Uses string at runtime but infers `IconName` for compile-time safety.
 * Use this in RPC contracts to get proper type inference.
 *
 * @example
 * const schema = z.object({ icon: lucideIconSchema.optional() });
 * // Infers: { icon?: IconName }
 */
export const lucideIconSchema = z.string() as z.ZodType<IconName>;

// ----------------------------------------------------------------------------
// Plugin-supplied icons
// ----------------------------------------------------------------------------

/** An inline SVG logo a plugin ships (sanitized by {@link sanitizeSvg}). */
export interface SvgIcon {
  svg: string;
}

/** A logo served from a URL (https, a same-origin path, or a small data image). */
export interface UrlIcon {
  url: string;
}

/**
 * Any icon a plugin may declare on a registry entry or strategy: a lucide /
 * built-in brand name, OR its own logo as inline `{ svg }` or `{ url }`. The
 * closed {@link IconName} set is only the convenience path; a third party never
 * needs a core edit to show its brand. Rendered by `DynamicIcon` in
 * `@checkstack/ui`.
 */
export type PluginIcon = IconName | SvgIcon | UrlIcon;

const MAX_SVG_BYTES = 16 * 1024;
const MAX_URL_LENGTH = 2048;

const SVG_ELEMENTS = new Set([
  "svg",
  "g",
  "path",
  "circle",
  "ellipse",
  "rect",
  "line",
  "polyline",
  "polygon",
  "defs",
  "lineargradient",
  "radialgradient",
  "stop",
  "clippath",
  "mask",
  "title",
  "desc",
]);
/** Canonical (camelCase) element names for the output. */
const ELEMENT_CASE: Record<string, string> = {
  lineargradient: "linearGradient",
  radialgradient: "radialGradient",
  clippath: "clipPath",
};
const SVG_ATTRIBUTES = new Set([
  "viewbox",
  "width",
  "height",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "d",
  "points",
  "transform",
  "fill",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-opacity",
  "fill-opacity",
  "fill-rule",
  "clip-rule",
  "opacity",
  "offset",
  "stop-color",
  "stop-opacity",
  "gradientunits",
  "gradienttransform",
  "clippathunits",
  "maskunits",
  "maskcontentunits",
  "fx",
  "fy",
  "preserveaspectratio",
  "id",
  "clip-path",
  "mask",
  "xmlns",
  "version",
  "href",
  "xlink:href",
  "xmlns:xlink",
]);
const ATTRIBUTE_CASE: Record<string, string> = {
  viewbox: "viewBox",
  gradientunits: "gradientUnits",
  gradienttransform: "gradientTransform",
  clippathunits: "clipPathUnits",
  maskunits: "maskUnits",
  maskcontentunits: "maskContentUnits",
  preserveaspectratio: "preserveAspectRatio",
};
const PAINT_ATTRIBUTES = new Set([
  "fill",
  "stroke",
  "clip-path",
  "mask",
  "stop-color",
]);

function escapeAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

const BASIC_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/** Decode only the five basic entities; anything else makes the value invalid. */
function decodeBasicEntities(value: string): string | undefined {
  let invalid = false;
  const decoded = value.replaceAll(/&([#\w]+);/g, (_m, name: string) => {
    const replacement = BASIC_ENTITIES[name];
    if (replacement === undefined) invalid = true;
    return replacement ?? "";
  });
  return invalid ? undefined : decoded;
}

/** An attribute value is safe when it holds no script vector or external ref. */
function isSafeAttributeValue({
  name,
  value,
}: {
  name: string;
  value: string;
}): boolean {
  const lowered = value.toLowerCase().replaceAll(/\s+/g, "");
  if (/javascript:|vbscript:|data:|expression\(|<|@import/.test(lowered))
    return false;
  if (name === "href" || name === "xlink:href")
    return /^#[\w-]+$/.test(value.trim());
  if (lowered.includes("url(")) {
    if (!PAINT_ATTRIBUTES.has(name)) return false;
    return /^url\(#[\w-]+\)(none|currentcolor|#[0-9a-f]+)?$/.test(lowered);
  }
  return true;
}

/**
 * Reduce untrusted SVG markup to a safe subset, or `undefined` when nothing
 * usable is left. Pure string processing (no DOM), so it runs identically on
 * the backend (contract validation) and in the browser (before rendering).
 *
 * Only the elements and presentation attributes of a logo survive; scripts,
 * `<style>`, `<foreignObject>`, event handlers, the `style` attribute, external
 * references (only `#fragment` hrefs and `url(#id)` paint refs are kept),
 * comments, CDATA, doctypes and non-basic entities are dropped. The output is
 * re-serialized and re-escaped from tokens, so it is idempotent.
 */
export function sanitizeSvg({ svg }: { svg: string }): string | undefined {
  if (svg.length > MAX_SVG_BYTES) return undefined;
  const tagPattern =
    /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>/y;
  const stack: string[] = [];
  const out: string[] = [];
  let position = 0;
  let sawRoot = false;
  let dropDepth = 0; // inside a disallowed element: skip its whole subtree
  const dropStack: string[] = [];
  const source = svg.trim();

  while (position < source.length) {
    const next = source.indexOf("<", position);
    const text = source.slice(position, next === -1 ? source.length : next);
    if (text.length > 0 && dropDepth === 0) {
      const parent = stack.at(-1);
      if (parent === "title" || parent === "desc") {
        const decoded = decodeBasicEntities(text);
        if (decoded === undefined) return undefined;
        out.push(escapeText(decoded));
      } else if (text.trim().length > 0) {
        // Stray text inside a graphic element is meaningless in a logo.
        const decoded = decodeBasicEntities(text);
        if (decoded === undefined) return undefined;
      }
    }
    if (next === -1) break;
    if (source.startsWith("<!--", next)) {
      const end = source.indexOf("-->", next + 4);
      if (end === -1) return undefined;
      position = end + 3;
      continue;
    }
    if (
      source.startsWith("<![CDATA[", next) ||
      source.startsWith("<!", next) ||
      source.startsWith("<?", next)
    ) {
      const end = source.indexOf(">", next);
      if (end === -1) return undefined;
      if (source.startsWith("<![CDATA[", next)) {
        const cdataEnd = source.indexOf("]]>", next);
        position = cdataEnd === -1 ? source.length : cdataEnd + 3;
      } else {
        position = end + 1;
      }
      continue;
    }
    tagPattern.lastIndex = next;
    const match = tagPattern.exec(source);
    if (!match) return undefined; // malformed markup: refuse rather than guess
    position = tagPattern.lastIndex;
    const closing = match[1] === "/";
    const rawName = match[2].toLowerCase();
    const selfClosing = match[4] === "/";
    const allowed = SVG_ELEMENTS.has(rawName);

    if (dropDepth > 0) {
      if (closing) {
        if (dropStack.at(-1) === rawName) {
          dropStack.pop();
          dropDepth -= 1;
        }
      } else if (!selfClosing) {
        dropStack.push(rawName);
        dropDepth += 1;
      }
      continue;
    }
    if (!allowed) {
      // `script`, `style`, `foreignobject`, `use`, `image`, `a`, ...: gone with their content.
      if (!closing && !selfClosing) {
        dropStack.push(rawName);
        dropDepth = 1;
      }
      continue;
    }
    if (closing) {
      if (stack.at(-1) !== rawName) return undefined;
      stack.pop();
      out.push(`</${ELEMENT_CASE[rawName] ?? rawName}>`);
      continue;
    }
    if (stack.length === 0) {
      if (rawName !== "svg" || sawRoot) return undefined;
      sawRoot = true;
    } else if (rawName === "svg") {
      continue;
    }
    const attributes: string[] = [];
    const attributePattern =
      /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
    for (const attribute of match[3].matchAll(attributePattern)) {
      const name = attribute[1].toLowerCase();
      if (!SVG_ATTRIBUTES.has(name)) continue;
      const decoded = decodeBasicEntities(attribute[2] ?? attribute[3] ?? "");
      if (decoded === undefined) continue;
      if (!isSafeAttributeValue({ name, value: decoded })) continue;
      attributes.push(
        `${ATTRIBUTE_CASE[name] ?? name}="${escapeAttribute(decoded)}"`,
      );
    }
    const tagName = ELEMENT_CASE[rawName] ?? rawName;
    out.push(
      `<${tagName}${attributes.length > 0 ? ` ${attributes.join(" ")}` : ""}${selfClosing ? "/" : ""}>`,
    );
    if (!selfClosing) stack.push(rawName);
  }

  if (!sawRoot || stack.length > 0 || dropDepth > 0) return undefined;
  const result = out.join("");
  // Something must actually draw.
  return /<(path|circle|ellipse|rect|line|polyline|polygon)\b/.test(result)
    ? result
    : undefined;
}

/**
 * Whether `url` may be used as a logo: `https://`, a same-origin absolute path
 * (`/assets/...`, not protocol-relative `//host`), or a small inline raster /
 * SVG data image (`data:image/png|webp|svg+xml`). Everything else, notably
 * `javascript:`, `http:` and other `data:` types, is refused.
 */
export function isAllowedIconUrl({ url }: { url: string }): boolean {
  if (url.length === 0 || url.length > MAX_URL_LENGTH) return false;
  for (const character of url) {
    const code = character.codePointAt(0) ?? 0;
    if (code <= 0x1F || /\s/.test(character)) return false;
  }
  if (url.startsWith("https://")) return true;
  if (url.startsWith("/")) return !url.startsWith("//") && !url.includes("\\");
  return /^data:image\/(png|webp|svg\+xml)[;,]/i.test(url);
}

/**
 * Zod schema of a {@link PluginIcon} for contracts: a name (any string, typed
 * `IconName`; an unknown name renders the fallback icon), `{ svg }` that
 * sanitizes to a drawable `<svg>` (max 16 KB), or `{ url }` per
 * {@link isAllowedIconUrl} (max 2 KB).
 */
export const pluginIconSchema: z.ZodType<PluginIcon> = z.union([
  z.string().max(100) as z.ZodType<IconName>,
  z
    .object({ svg: z.string().max(MAX_SVG_BYTES) })
    .strict()
    .refine((value) => sanitizeSvg({ svg: value.svg }) !== undefined, {
      message: "svg must be a drawable, sanitizable <svg> element",
    }),
  z
    .object({ url: z.string().max(MAX_URL_LENGTH) })
    .strict()
    .refine((value) => isAllowedIconUrl({ url: value.url }), {
      message:
        "url must be https://, a same-origin /path, or a data:image/png|webp|svg+xml",
    }),
]);
