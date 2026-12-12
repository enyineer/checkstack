/**
 * Pure classifier for Tailwind class tokens against the Porcelain visual rules.
 *
 * Kept free of any ESLint / AST dependency so it can be unit-tested directly
 * and reused by tooling that scans class strings (e.g. the style budget).
 *
 * A "token" is one whitespace-separated entry of a class string, possibly with
 * variants (`dark:hover:bg-violet-500/20`), an important marker (`!shadow-lg`)
 * or a negative sign (`-to-x`). Variants are stripped before matching; the
 * reported token is always the original text so the message points at exactly
 * what the author wrote.
 */

/** Tailwind's built-in colour palette names (v3 + v4). Any of them is raw. */
export const PALETTE_HUES = [
  "slate",
  "gray",
  "zinc",
  "neutral",
  "stone",
  "red",
  "orange",
  "amber",
  "yellow",
  "lime",
  "green",
  "emerald",
  "teal",
  "cyan",
  "sky",
  "blue",
  "indigo",
  "violet",
  "purple",
  "fuchsia",
  "pink",
  "rose",
];

/** Utility prefixes that take a colour value. */
const COLOR_UTILITIES = [
  "bg",
  "text",
  "border",
  "border-[xytrblse]",
  "ring",
  "ring-offset",
  "fill",
  "stroke",
  "outline",
  "decoration",
  "divide",
  "placeholder",
  "caret",
  "accent",
  "shadow",
];

const COLOR_UTILITY_SOURCE = `(?:${COLOR_UTILITIES.join("|")})`;

const PALETTE_COLOR_REGEX = new RegExp(
  `^${COLOR_UTILITY_SOURCE}-(${PALETTE_HUES.join("|")})-(?:50|[1-9]00|950)$`,
);

const BLACK_WHITE_REGEX = new RegExp(`^${COLOR_UTILITY_SOURCE}-(white|black)$`);

/** `bg-gradient-to-r`, `bg-linear-to-r` (v4), `bg-radial`, `bg-conic-*`. */
const GRADIENT_BG_REGEX = /^bg-(?:gradient|linear|radial|conic)(?:-|$)/;
/** Gradient colour stops: `from-*`, `via-*`, `to-*` (and their `%` positions). */
const GRADIENT_STOP_REGEX = /^(?:from|via|to)-/;

const SHADOW_REGEX = /^(?:drop-)?shadow(?:-|$)/;
const BLUR_REGEX = /^(?:backdrop-)?blur(?:-|$)/;

/** Arbitrary colour values: `bg-[#123]`, `text-[rgb(0_0_0)]`, `fill-[hsl(10,5%,5%)]`. */
const ARBITRARY_COLOR_REGEX =
  /\[(?:#[\da-f]{3,8}\b|(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\((?!\s*var\())/i;

/** `rounded-full` and its per-side / per-corner forms. */
const ROUNDED_FULL_REGEX =
  /^rounded(?:-(?:t|b|l|r|s|e|tl|tr|bl|br|ss|se|es|ee))?-full$/;

/** A thick left (or inline-start) border: the classic status stripe. */
const STRIPE_REGEX = /^border-(?:l|s)-(?:[2-9]|\[[^\]]+\])$/;

/** Infinite, attention-grabbing animations. */
const ANIMATION_REGEX = /^animate-(?:pulse|spin|ping|bounce)$/;

/** `rounded-xl` and larger, plus per-side / per-corner forms. */
const LARGE_RADIUS_REGEX =
  /^rounded(?:-(?:t|b|l|r|s|e|tl|tr|bl|br|ss|se|es|ee))?-(?:xl|2xl|3xl|4xl)$/;

/**
 * A tinted primary fill: `bg-primary/10`, `bg-primary/[0.08]`. In Porcelain
 * `primary` is the ink fill of THE primary button; a translucent tint of it is
 * the legacy "accent chip / icon bubble / selected row" look. A solid
 * `bg-primary` stays allowed (the ink button, switch thumb, progress bar) and
 * so do tints inside an interaction-state variant (`hover:bg-primary/90` is
 * only the ink button darkening).
 */
const PRIMARY_TINT_REGEX = /^bg-primary\/(?!100$)(?:\d+|\[[^\]]+\])$/;
/**
 * One variant segment (the text between `:` separators, before the utility)
 * that is an interaction state. Tested per segment, anchored, so the check is
 * linear in the class length (an unanchored scan over the whole token
 * backtracks polynomially on input like `:data-[:data-[...`).
 */
const INTERACTION_VARIANT_SEGMENT_REGEX =
  /^(?:hover|active|focus|focus-visible|focus-within|disabled|group-hover.*|peer-.*|aria-.*|data-\[[^\]]*\])$/;

/** True when any variant prefix of `token` (e.g. `hover:`) is an interaction state. */
function hasInteractionVariant(token) {
  const segments = token.split(":");
  segments.pop(); // the utility itself, not a variant
  return segments.some((segment) =>
    INTERACTION_VARIANT_SEGMENT_REGEX.test(segment),
  );
}

/** Text sizes at or below 12px: `text-xs`, `text-[11px]`, `text-[0.7rem]`. */
const SMALL_TEXT_REGEX =
  /^text-(?:xs|2xs|3xs|\[(?:[0-9]|1[0-2])(?:\.\d+)?px\]|\[0?\.[5-7]\d*rem\])$/;
/** Wide letter-spacing: `tracking-wide|wider|widest` or an arbitrary >= .05em. */
const WIDE_TRACKING_REGEX =
  /^tracking-(?:wide|wider|widest|\[(?:0?\.(?:0[5-9]|[1-9]\d*)|[1-9]\d*(?:\.\d+)?)em\])$/;

export const DEFAULT_ALLOWED_SHADOWS = ["shadow-float", "shadow-none"];

/**
 * Strip Tailwind variants (`dark:`, `hover:`, `[&>svg]:`, `group-hover/x:`),
 * the important marker and the negative sign from a class token. Colons inside
 * arbitrary-value brackets are kept.
 * @param {string} token
 * @returns {string}
 */
export function baseUtility(token) {
  let depth = 0;
  let lastColon = -1;
  // Class tokens are ASCII, so code-point indices equal string indices.
  for (const [index, char] of [...token].entries()) {
    if (char === "[") depth++;
    else if (char === "]") depth = Math.max(0, depth - 1);
    else if (char === ":" && depth === 0) lastColon = index;
  }
  let base = token.slice(lastColon + 1);
  if (base.startsWith("!")) base = base.slice(1);
  if (base.endsWith("!")) base = base.slice(0, -1);
  if (base.startsWith("-")) base = base.slice(1);
  return base;
}

/**
 * Remove a trailing opacity modifier (`/20`, `/[0.3]`) from a utility.
 * @param {string} base
 * @returns {string}
 */
function withoutOpacity(base) {
  // Linear: split at the last "/" and test only the suffix (an anchored
  // pattern on the whole token backtracks polynomially on long input).
  const slash = base.lastIndexOf("/");
  if (slash === -1) return base;
  const suffix = base.slice(slash + 1);
  return /^(?:\d+|\[[^\]/]+\])$/.test(suffix) ? base.slice(0, slash) : base;
}

/**
 * Suggest the token(s) to use instead of a raw palette hue.
 * @param {string} hue
 * @returns {string}
 */
export function suggestTokenForHue(hue) {
  switch (hue) {
    case "red":
    case "rose": {
      return "the status-down token (text-status-down-text, bg-status-down) or destructive";
    }
    case "green":
    case "emerald":
    case "lime":
    case "teal": {
      return "the status-up token (text-status-up-text, bg-status-up)";
    }
    case "amber":
    case "yellow":
    case "orange": {
      return "the status-degraded token (text-status-degraded-text, bg-status-degraded)";
    }
    case "blue":
    case "indigo":
    case "sky":
    case "cyan":
    case "violet":
    case "purple":
    case "fuchsia":
    case "pink": {
      return "text-link for links / selection, or a neutral token (ink, muted-foreground); colour is reserved for status";
    }
    case "white": {
      return "bg-surface, or the matching *-foreground token on a solid fill";
    }
    case "black": {
      return "text-ink (foreground) or bg-ground";
    }
    default: {
      return "a neutral token (text-ink, text-muted-foreground, border-border, bg-surface, bg-surface-inset)";
    }
  }
}

/**
 * @typedef {object} ClassifyOptions
 * @property {Set<string>} [allowedShadows]  shadow utilities that are allowed
 *   (the floating-layer token).
 * @property {Set<string>} [allowedClasses]  exact tokens to ignore entirely.
 */

/**
 * @typedef {object} Violation
 * @property {"gradient" | "shadow" | "blur" | "glow" | "aurora" | "paletteColor" | "arbitraryColor" | "roundedFull" | "largeRadius" | "primaryFill" | "eyebrow" | "stripe" | "animation"} family
 * @property {string} token     the original token as written
 * @property {string} [suggestion]
 */

/**
 * Classify ONE class token. Returns the first matching violation family, or
 * undefined when the token is allowed.
 * @param {string} token
 * @param {ClassifyOptions} [options]
 * @returns {Violation | undefined}
 */
export function classifyClassToken(token, options = {}) {
  if (token.length === 0) return;
  const allowedClasses = options.allowedClasses ?? new Set();
  if (allowedClasses.has(token)) return;
  const base = baseUtility(token);
  if (base.length === 0 || allowedClasses.has(base)) return;
  const lower = base.toLowerCase();

  if (lower.includes("aurora")) return { family: "aurora", token };
  if (lower.includes("glow")) return { family: "glow", token };

  if (GRADIENT_BG_REGEX.test(base) || GRADIENT_STOP_REGEX.test(base)) {
    return { family: "gradient", token };
  }

  if (BLUR_REGEX.test(base)) return { family: "blur", token };

  const noOpacity = withoutOpacity(base);

  const palette = PALETTE_COLOR_REGEX.exec(noOpacity);
  if (palette) {
    return {
      family: "paletteColor",
      token,
      suggestion: suggestTokenForHue(palette[1]),
    };
  }
  const blackWhite = BLACK_WHITE_REGEX.exec(noOpacity);
  if (blackWhite) {
    return {
      family: "paletteColor",
      token,
      suggestion: suggestTokenForHue(blackWhite[1]),
    };
  }

  if (ARBITRARY_COLOR_REGEX.test(base)) {
    return { family: "arbitraryColor", token };
  }

  if (SHADOW_REGEX.test(base)) {
    const allowedShadows =
      options.allowedShadows ?? new Set(DEFAULT_ALLOWED_SHADOWS);
    if (allowedShadows.has(noOpacity)) return;
    return { family: "shadow", token };
  }

  if (ROUNDED_FULL_REGEX.test(base)) return { family: "roundedFull", token };
  if (LARGE_RADIUS_REGEX.test(base)) return { family: "largeRadius", token };
  if (PRIMARY_TINT_REGEX.test(base) && !hasInteractionVariant(token)) {
    return { family: "primaryFill", token };
  }
  if (STRIPE_REGEX.test(base)) return { family: "stripe", token };
  if (ANIMATION_REGEX.test(base)) return { family: "animation", token };

  return;
}

/**
 * Detect an uppercase / mono "eyebrow" among the tokens of ONE class set.
 *
 * Eyebrow = a small label shouted in capitals or tracked out. Precisely:
 *
 *   - `uppercase` + (text <= 12px OR wide tracking), unless the set is
 *     monospace WITHOUT wide tracking (`uppercase font-mono text-xs` is a code
 *     token such as a log level and stays allowed);
 *   - `font-mono` + wide tracking + (`uppercase` OR text <= 12px): the mono
 *     eyebrow.
 *
 * Variants are stripped (`sm:uppercase` counts). Returns the token to report,
 * or undefined.
 * @param {string[]} tokens
 * @returns {Violation | undefined}
 */
export function classifyEyebrow(tokens) {
  let uppercase;
  let mono = false;
  let small = false;
  let wide = false;
  for (const token of tokens) {
    const base = baseUtility(token);
    if (base === "uppercase") uppercase ??= token;
    else if (base === "font-mono") mono = true;
    else if (SMALL_TEXT_REGEX.test(base)) small = true;
    else if (WIDE_TRACKING_REGEX.test(base)) wide = true;
  }
  if (uppercase !== undefined) {
    if (!mono && (small || wide))
      return { family: "eyebrow", token: uppercase };
    if (mono && wide) return { family: "eyebrow", token: uppercase };
    return;
  }
  if (mono && wide && small) return { family: "eyebrow", token: "font-mono" };
  return;
}

/**
 * Classify every token of a class string (token-level families only).
 * @param {string} value
 * @param {ClassifyOptions} [options]
 * @returns {Violation[]}
 */
export function classifyClassString(value, options = {}) {
  const violations = [];
  for (const token of value.split(/\s+/)) {
    const violation = classifyClassToken(token, options);
    if (violation) violations.push(violation);
  }
  return violations;
}

// ---------------------------------------------------------------------------
// "Does this arbitrary string look like a Tailwind class string?"
// ---------------------------------------------------------------------------

const UTILITY_PREFIXES = [
  "bg",
  "text",
  "border",
  "rounded",
  "shadow",
  "ring",
  "fill",
  "stroke",
  "outline",
  "divide",
  "p",
  "px",
  "py",
  "pt",
  "pr",
  "pb",
  "pl",
  "ps",
  "pe",
  "m",
  "mx",
  "my",
  "mt",
  "mr",
  "mb",
  "ml",
  "ms",
  "me",
  "gap",
  "gap-x",
  "gap-y",
  "space-x",
  "space-y",
  "w",
  "h",
  "min-w",
  "min-h",
  "max-w",
  "max-h",
  "size",
  "flex",
  "grid",
  "col",
  "row",
  "inset",
  "inset-x",
  "inset-y",
  "top",
  "right",
  "bottom",
  "left",
  "z",
  "opacity",
  "font",
  "leading",
  "tracking",
  "items",
  "justify",
  "self",
  "content",
  "place",
  "overflow",
  "object",
  "cursor",
  "select",
  "pointer-events",
  "transition",
  "duration",
  "ease",
  "delay",
  "animate",
  "translate",
  "rotate",
  "scale",
  "origin",
  "order",
  "basis",
  "grow",
  "shrink",
  "line-clamp",
  "whitespace",
  "break",
  "aspect",
  "columns",
  "backdrop",
  "blur",
  "drop-shadow",
  "decoration",
  "underline-offset",
  "accent",
  "caret",
  "resize",
  "snap",
  "scroll",
  "touch",
  "list",
  "table",
  "placeholder",
  "mix-blend",
  "sr",
  "float",
  "clear",
  "tabular",
  "hyphens",
];

const UTILITY_KEYWORDS = new Set([
  "flex",
  "grid",
  "block",
  "inline",
  "inline-block",
  "inline-flex",
  "inline-grid",
  "hidden",
  "contents",
  "relative",
  "absolute",
  "fixed",
  "sticky",
  "static",
  "truncate",
  "uppercase",
  "lowercase",
  "capitalize",
  "italic",
  "underline",
  "overline",
  "line-through",
  "no-underline",
  "border",
  "rounded",
  "shadow",
  "transition",
  "container",
  "sr-only",
  "not-sr-only",
  "grow",
  "shrink",
  "visible",
  "invisible",
  "isolate",
  "antialiased",
  "outline",
  "ring",
  "blur",
  "resize",
  "tabular-nums",
  "ordinal",
  "prose",
]);

const PREFIX_SOURCE = UTILITY_PREFIXES.join("|");
const UTILITY_REGEX = new RegExp(
  String.raw`^(?:${PREFIX_SOURCE})-[\w./%#()\[\]:,-]+$`,
);
/** `from-*` / `via-*` / `to-*` only count with a colour or a position value. */
const GRADIENT_STOP_STRICT_REGEX = new RegExp(
  String.raw`^(?:from|via|to)-(?:\[[^\]]+\]|\d+%|(?:${PALETTE_HUES.join("|")})-\d+(?:/\d+)?|(?:primary|secondary|surface|ink|background|foreground|card|muted|accent|border)(?:-[a-z]+)*(?:/\d+)?)$`,
);

/**
 * Is this ONE token, variants stripped, shaped like a Tailwind utility?
 * @param {string} token
 * @returns {boolean}
 */
export function looksLikeClassToken(token) {
  const base = baseUtility(token);
  if (base.length === 0) return false;
  if (UTILITY_KEYWORDS.has(base)) return true;
  if (GRADIENT_STOP_STRICT_REGEX.test(base)) return true;
  if (/^(?:from|via|to)-/.test(base)) return false;
  return UTILITY_REGEX.test(base);
}

/**
 * Heuristic: does an arbitrary string literal look like a Tailwind class
 * string? True when it is not a URL / path / sentence and at least 60% of its
 * whitespace-separated tokens look like utilities (two or more tokens), or the
 * single token is a hyphenated utility (`bg-violet-500`, `rounded-xl`).
 * Plain words (`blur`, `uppercase`) alone are NOT class strings, so event names
 * and enum values never match.
 * @param {string} value
 * @returns {boolean}
 */
export function looksLikeClassString(value) {
  const trimmed = value.trim();
  if (trimmed.length < 5 || trimmed.length > 2000) return false;
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) || trimmed.startsWith("/")) {
    return false;
  }
  const tokens = trimmed.split(/\s+/);
  if (tokens.length === 1) {
    return trimmed.includes("-") && looksLikeClassToken(trimmed);
  }
  // Prose ends sentences with punctuation and capitalises: class strings do not.
  if (/[.!?]$/.test(trimmed)) return false;
  const matching = tokens.filter((token) => looksLikeClassToken(token)).length;
  return matching >= 2 && matching / tokens.length >= 0.6;
}

// ---------------------------------------------------------------------------
// Emoji and hard-coded hex colours in plain strings
// ---------------------------------------------------------------------------

const EMOJI_REGEX =
  /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|[\u26A0\u2714\u2716\u2757\u2764]/u;

/**
 * First emoji in a string, or undefined. Typographic symbols (arrows, bullets,
 * checkmarks without emoji presentation) are not emoji.
 * @param {string} value
 * @returns {string | undefined}
 */
export function findEmoji(value) {
  return EMOJI_REGEX.exec(value)?.[0];
}

const HEX_WHOLE_REGEX = /^#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})$/i;
/** A colour-bearing CSS property name (also custom props like `--brand-color`). */
const COLOR_PROPERTY_REGEX =
  /(?:color|background|fill|stroke|border|shadow|outline)/i;
/** A hex colour inside a declaration value. */
const HEX_IN_VALUE_REGEX = /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3})\b/i;

/**
 * The hex colour in an inline style string (`color: #7c3aed; padding: 4px`),
 * as the last 12 characters of `prop: ...#hex`. Splits into declarations and
 * tests each with simple, non-nested patterns so the scan is linear (one
 * unanchored regex over the whole string backtracked polynomially on
 * repeated property names).
 *
 * @param {string} value
 * @returns {string | undefined}
 */
function findHexInStyle(value) {
  for (const declaration of value.split(";")) {
    const colon = declaration.indexOf(":");
    if (colon === -1) continue;
    const property = declaration.slice(0, colon);
    if (!COLOR_PROPERTY_REGEX.test(property)) continue;
    const hex = HEX_IN_VALUE_REGEX.exec(declaration.slice(colon + 1));
    if (!hex) continue;
    const end = colon + 1 + hex.index + hex[0].length;
    return declaration.slice(0, end).trim().slice(-12);
  }
  return;
}
const COLOR_FUNCTION_WHOLE_REGEX =
  /^(?:rgba?|hsla?|oklch|oklab|lab|lch)\((?!\s*var\()/i;

/**
 * Is this plain string a hard-coded colour value used for styling: a whole
 * `#rrggbb` / `#rgb` / `rgb(...)` value, or a CSS declaration containing one?
 * @param {string} value
 * @returns {string | undefined} the offending snippet
 */
export function findHardcodedColor(value) {
  const trimmed = value.trim();
  if (HEX_WHOLE_REGEX.test(trimmed)) return trimmed;
  if (COLOR_FUNCTION_WHOLE_REGEX.test(trimmed)) return trimmed;
  return findHexInStyle(value);
}
