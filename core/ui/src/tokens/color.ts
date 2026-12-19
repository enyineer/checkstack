/**
 * Pure colour helpers for the Porcelain token pipeline: hex parsing, the
 * HSL triple format the CSS variables use (`H S% L%`, consumed as
 * `hsl(var(--x))` so Tailwind alpha modifiers keep working), alpha blending
 * for solid tints, and the WCAG 2.x contrast ratio used by the contrast test.
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb({ hex }: { hex: string }): Rgb {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) {
    throw new Error(`Invalid hex colour "${hex}" (expected #RRGGBB)`);
  }
  const value = Number.parseInt(match[1], 16);
  return {
    r: (value >> 16) & 0xFF,
    g: (value >> 8) & 0xFF,
    b: value & 0xFF,
  };
}

function hexPart(n: number): string {
  return Math.round(Math.min(255, Math.max(0, n)))
    .toString(16)
    .padStart(2, "0");
}

export function rgbToHex({ rgb }: { rgb: Rgb }): string {
  const part = hexPart;
  return `#${part(rgb.r)}${part(rgb.g)}${part(rgb.b)}`.toUpperCase();
}

/** Round to one decimal place and drop a trailing `.0`. */
function round1(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Convert `#RRGGBB` to the space-separated HSL triple used by the theme CSS
 * variables, e.g. `#24409E` -> `226 62.9% 38.1%`. One decimal place keeps the
 * round trip within one 8-bit step of the source hex.
 */
export function hexToHslTriple({ hex }: { hex: string }): string {
  const { r, g, b } = hexToRgb({ hex });
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const lightness = (max + min) / 2;
  const delta = max - min;
  let hue = 0;
  let saturation = 0;
  if (delta !== 0) {
    saturation = delta / (1 - Math.abs(2 * lightness - 1));
    switch (max) {
      case rn: {
        hue = ((gn - bn) / delta) % 6;
        break;
      }
      case gn: {
        hue = (bn - rn) / delta + 2;
        break;
      }
      default: {
        hue = (rn - gn) / delta + 4;
      }
    }
    hue *= 60;
    if (hue < 0) hue += 360;
  }
  return `${round1(hue)} ${round1(saturation * 100)}% ${round1(lightness * 100)}%`;
}

/** Parse an `H S% L%` triple back to `#RRGGBB` (used by tests). */
export function hslTripleToHex({ triple }: { triple: string }): string {
  const match = /^(-?[\d.]+) ([\d.]+)% ([\d.]+)%$/.exec(triple.trim());
  if (!match) throw new Error(`Invalid HSL triple "${triple}"`);
  const h = Number(match[1]) / 360;
  const s = Number(match[2]) / 100;
  const l = Number(match[3]) / 100;
  if (s === 0) {
    return rgbToHex({ rgb: { r: l * 255, g: l * 255, b: l * 255 } });
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t0: number) => {
    let t = t0;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return rgbToHex({
    rgb: {
      r: channel(h + 1 / 3) * 255,
      g: channel(h) * 255,
      b: channel(h - 1 / 3) * 255,
    },
  });
}

/** Solid colour of `top` painted at `alpha` over `bottom`. */
export function blendHex({
  top,
  bottom,
  alpha,
}: {
  top: string;
  bottom: string;
  alpha: number;
}): string {
  const a = hexToRgb({ hex: top });
  const b = hexToRgb({ hex: bottom });
  return rgbToHex({
    rgb: {
      r: a.r * alpha + b.r * (1 - alpha),
      g: a.g * alpha + b.g * (1 - alpha),
      b: a.b * alpha + b.b * (1 - alpha),
    },
  });
}

function linearChannel(c: number): number {
  const s = c / 255;
  return s <= 0.039_28 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance({ hex }: { hex: string }): number {
  const { r, g, b } = hexToRgb({ hex });
  const lin = linearChannel;
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG 2.x contrast ratio between two `#RRGGBB` colours (1..21). */
export function contrastRatio({ fg, bg }: { fg: string; bg: string }): number {
  const l1 = relativeLuminance({ hex: fg });
  const l2 = relativeLuminance({ hex: bg });
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}
