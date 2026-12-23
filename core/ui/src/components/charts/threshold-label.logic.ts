/** A box in px. */
export interface LabelBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** A label that found its place next to its line. */
export interface PlacedLabel {
  x: number;
  /** Text baseline. */
  y: number;
  anchor: "start" | "end";
  box: LabelBox;
}

const LABEL_HEIGHT = 11;
const CHAR_PX = 5.8;
/** Between the label and its line. */
const LINE_GAP = 3;

/** Length of the segment `a`-`b` that lies inside `box`, by sampling. */
function overlapOfSegment({
  a,
  b,
  box,
}: {
  a: { cx: number; cy: number };
  b: { cx: number; cy: number };
  box: LabelBox;
}): number {
  const lo = Math.min(a.cx, b.cx);
  const hi = Math.max(a.cx, b.cx);
  if (hi < box.left || lo > box.right) return 0;
  const steps = Math.max(1, Math.ceil(Math.hypot(b.cx - a.cx, b.cy - a.cy) / 2));
  let inside = 0;
  for (let i = 0; i <= steps; i += 1) {
    const x = a.cx + ((b.cx - a.cx) * i) / steps;
    const y = a.cy + ((b.cy - a.cy) * i) / steps;
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) inside += 1;
  }
  return inside;
}

/**
 * Where to write the name of a threshold line so that it does not sit on the
 * data: at the right end above the line, else below it, else at the left end.
 * When every place touches data, the one that touches it least wins (the label
 * has a halo, so it stays readable). Labels already placed are avoided too.
 */
export function placeThresholdLabel({
  text,
  lineY,
  plot,
  lines,
  taken = [],
}: {
  text: string;
  lineY: number;
  plot: LabelBox;
  /** The drawn series in px, null where a line breaks. */
  lines: ReadonlyArray<ReadonlyArray<{ cx: number; cy: number } | null>>;
  taken?: ReadonlyArray<LabelBox>;
}): PlacedLabel {
  const width = text.length * CHAR_PX;
  const candidates = (["end", "start"] as const).flatMap((anchor) =>
    (["above", "below"] as const).flatMap((side) => {
      const top =
        side === "above" ? lineY - LINE_GAP - LABEL_HEIGHT : lineY + LINE_GAP;
      if (top < plot.top - 1 || top + LABEL_HEIGHT > plot.bottom + 1) return [];
      const left = anchor === "end" ? plot.right - 2 - width : plot.left + 4;
      const box = { left, right: left + width, top, bottom: top + LABEL_HEIGHT };
      return [
        { anchor, box, x: anchor === "end" ? box.right : left, y: box.bottom - 2 },
      ];
    }),
  );
  const cost = (box: LabelBox): number => {
    let total = 0;
    for (const other of taken) {
      if (
        other.left < box.right &&
        other.right > box.left &&
        other.top < box.bottom &&
        other.bottom > box.top
      ) {
        total += 1000;
      }
    }
    for (const line of lines) {
      for (const [i, point] of line.entries()) {
        if (point === null) continue;
        const next = line[i + 1] ?? null;
        total += overlapOfSegment({ a: point, b: next ?? point, box });
      }
    }
    return total;
  };
  const top = Math.max(plot.top, lineY - LINE_GAP - LABEL_HEIGHT);
  let best: PlacedLabel = {
    anchor: "end",
    x: plot.right - 2,
    y: top + LABEL_HEIGHT - 2,
    box: { left: plot.right - 2 - width, right: plot.right - 2, top, bottom: top + LABEL_HEIGHT },
  };
  let least = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const c = cost(candidate.box);
    if (c < least) {
      least = c;
      best = candidate;
    }
  }
  return best;
}
