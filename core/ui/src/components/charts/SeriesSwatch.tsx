import React, { useId } from "react";

/** Length of one repeat of a `stroke-dasharray`. */
function dashPeriod(dash: string): number {
  return dash.split(/\s+/).reduce((sum, part) => sum + (Number(part) || 0), 0);
}

/**
 * The SVG `<pattern>` that fills a bar of a series whose line would be dashed:
 * diagonal stripes with that same dash, on a lighter ground. So a bar series has
 * a texture wherever a line series has a dash, and none looks like another.
 * Put it in `<defs>` and fill with `url(#id)`; a series without a dash is solid.
 */
export const SeriesFillPattern: React.FC<{
  id: string;
  color: string;
  dash: string;
}> = ({ id, color, dash }) => {
  const height = dashPeriod(dash);
  return (
    <pattern
      id={id}
      data-series-fill={`${color} ${dash}`}
      width={5}
      height={height}
      patternUnits="userSpaceOnUse"
      patternTransform="rotate(45)"
    >
      <rect width={5} height={height} fill={color} fillOpacity={0.35} />
      <line
        x1={1.5}
        y1={0}
        x2={1.5}
        y2={height}
        stroke={color}
        strokeWidth={3}
        strokeDasharray={dash}
      />
    </pattern>
  );
};

/** The fill of a series as an element that covers its (sized) parent. */
export const SeriesFill: React.FC<{ color: string; dash?: string }> = ({ color, dash }) => {
  const id = useId();
  return (
    <svg width="100%" height="100%" aria-hidden="true" className="block">
      {dash !== undefined && (
        <defs>
          <SeriesFillPattern id={id} color={color} dash={dash} />
        </defs>
      )}
      <rect width="100%" height="100%" fill={dash === undefined ? color : `url(#${id})`} />
    </svg>
  );
};

/**
 * The little key in front of a series name: a piece of its line, dash included,
 * or a filled square for bars and slices. Legend and tooltip both use it, so
 * they always match what is drawn.
 */
export const SeriesSwatch: React.FC<{
  color: string;
  dash?: string;
  /** Draw a filled square instead of a line; a dash becomes its texture. */
  filled?: boolean;
}> = ({ color, dash, filled = false }) => {
  if (filled) {
    return (
      <span
        aria-hidden="true"
        data-swatch="fill"
        className="inline-block h-3 w-3 shrink-0 overflow-hidden rounded-[2px]"
      >
        <SeriesFill color={color} dash={dash} />
      </span>
    );
  }
  return (
    <svg
      width={18}
      height={8}
      viewBox="0 0 18 8"
      aria-hidden="true"
      data-swatch="line"
      className="shrink-0"
    >
      <line x1={0} y1={4} x2={18} y2={4} stroke={color} strokeWidth={3} strokeDasharray={dash} />
    </svg>
  );
};
