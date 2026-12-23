import { hexToRgb } from "./color";

/**
 * How far apart two colours look, for normal vision and for the three kinds of
 * colour blindness. Used by the palette tests, so "can these series be told
 * apart" is a measured number and never a judgement by eye.
 *
 * Distance is Euclidean in OKLab, times 100. Colour blindness is simulated with
 * the Machado, Oliveira & Fernandes (2009) matrices at full severity, applied
 * to linear RGB. As a scale: below 6 two marks are easily mixed up, from 8 they
 * are told apart without help, and 15 is clearly another colour.
 */
export type ColorVision = "normal" | "protan" | "deutan" | "tritan";

/** The three simulated kinds of colour blindness. */
export const COLOR_BLINDNESS: ReadonlyArray<Exclude<ColorVision, "normal">> = [
  "protan",
  "deutan",
  "tritan",
];

type Triple = readonly [number, number, number];

const SIMULATION: Record<
  Exclude<ColorVision, "normal">,
  readonly [Triple, Triple, Triple]
> = {
  protan: [
    [0.152_286, 1.052_583, -0.204_868],
    [0.114_503, 0.786_281, 0.099_216],
    [-0.003_882, -0.048_116, 1.051_998],
  ],
  deutan: [
    [0.367_322, 0.860_646, -0.227_968],
    [0.280_085, 0.672_501, 0.047_413],
    [-0.011_82, 0.042_94, 0.968_881],
  ],
  tritan: [
    [1.255_528, -0.076_749, -0.178_779],
    [-0.078_411, 0.930_809, 0.147_602],
    [0.004_733, 0.691_367, 0.3039],
  ],
};

function linear(channel: number): number {
  const v = channel / 255;
  return v <= 0.040_45 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function linearRgb({ hex }: { hex: string }): Triple {
  const { r, g, b } = hexToRgb({ hex });
  return [linear(r), linear(g), linear(b)];
}

function simulate({ rgb, vision }: { rgb: Triple; vision: ColorVision }): Triple {
  if (vision === "normal") return rgb;
  const row = (m: Triple): number =>
    Math.min(1, Math.max(0, m[0] * rgb[0] + m[1] * rgb[1] + m[2] * rgb[2]));
  const [r, g, b] = SIMULATION[vision];
  return [row(r), row(g), row(b)];
}

function oklab({ rgb: [r, g, b] }: { rgb: Triple }): Triple {
  const l = Math.cbrt(0.412_221_470_8 * r + 0.536_332_536_3 * g + 0.051_445_992_9 * b);
  const m = Math.cbrt(0.211_903_498_2 * r + 0.680_699_545_1 * g + 0.107_396_956_6 * b);
  const s = Math.cbrt(0.088_302_461_9 * r + 0.281_718_837_6 * g + 0.629_978_700_5 * b);
  return [
    0.210_454_255_3 * l + 0.793_617_785 * m - 0.004_072_046_8 * s,
    1.977_998_495_1 * l - 2.428_592_205 * m + 0.450_593_709_9 * s,
    0.025_904_037_1 * l + 0.782_771_766_2 * m - 0.808_675_766 * s,
  ];
}

/** Perceived distance between two hex colours (OKLab, times 100). */
export function colorDistance({
  a,
  b,
  vision = "normal",
}: {
  a: string;
  b: string;
  vision?: ColorVision;
}): number {
  const x = oklab({ rgb: simulate({ rgb: linearRgb({ hex: a }), vision }) });
  const y = oklab({ rgb: simulate({ rgb: linearRgb({ hex: b }), vision }) });
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/** The smallest distance over the three kinds of colour blindness. */
export function worstColorBlindDistance({ a, b }: { a: string; b: string }): number {
  return Math.min(
    ...COLOR_BLINDNESS.map((vision) => colorDistance({ a, b, vision })),
  );
}
