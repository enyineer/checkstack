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

const BLACK_WHITE_REGEX = new RegExp(
  `^${COLOR_UTILITY_SOURCE}-(white|black)$`,
);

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
 * @property {"gradient" | "shadow" | "blur" | "glow" | "aurora" | "paletteColor" | "arbitraryColor" | "roundedFull" | "stripe" | "animation"} family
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
  if (STRIPE_REGEX.test(base)) return { family: "stripe", token };
  if (ANIMATION_REGEX.test(base)) return { family: "animation", token };

  return;
}

/**
 * Classify every token of a class string.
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
