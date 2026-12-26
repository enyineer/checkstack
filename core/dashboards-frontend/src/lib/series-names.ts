import { collectSeries, type DataFrame, type TimeSeries } from "@checkstack/dashboards-common";

/** `key=value`, as a data source names a series it split by one label. */
const LABEL_NAME = /^([^=\s{}"]+)=(.+)$/;

/**
 * The names a panel shows, by series id. When every series is one value of the
 * same label, the key says nothing: `region=eu-west-1` reads `eu-west-1`. An
 * "Other" series does not count, it has no value of its own.
 */
export function seriesDisplayNames({
  series,
}: {
  series: ReadonlyArray<TimeSeries>;
}): Map<string, string> {
  const own = series.filter((s) => s.otherCount === undefined);
  const parts = own.map((s) => LABEL_NAME.exec(s.name));
  const key = parts[0]?.[1];
  const shared =
    own.length > 1 && key !== undefined && parts.every((part) => part?.[1] === key);
  return new Map(
    series.map((s) => [
      s.id,
      shared && s.otherCount === undefined ? s.name.slice(key.length + 1) : s.name,
    ]),
  );
}

/**
 * The line under a chart that stands for more series than it draws:
 * "9 of 14 shown, the rest is in Other". Undefined when everything is drawn.
 */
export function shownNote({
  series,
  drawn = series.length,
}: {
  series: ReadonlyArray<TimeSeries>;
  /** How many of `series` the visualization has room for. */
  drawn?: number;
}): string | undefined {
  const visible = series.slice(0, drawn);
  const own = visible.filter((s) => s.otherCount === undefined).length;
  const total = series.reduce((sum, s) => sum + (s.otherCount ?? 1), 0);
  if (own === total) return undefined;
  const rest = visible.some((s) => s.otherCount !== undefined) && drawn >= series.length;
  return `${own} of ${total} shown${rest ? ", the rest is in Other" : ""}`;
}

/** Everything a panel has to say about data it does not draw, in one line. */
export function panelNote({
  frames,
  drawn,
}: {
  frames: DataFrame[];
  drawn?: number;
}): string | undefined {
  const notices = frames.flatMap((f) =>
    f.notice === undefined ? [] : [f.notice],
  );
  const shown = shownNote({ series: collectSeries({ frames }), drawn });
  const parts = [...(shown === undefined ? [] : [`${shown}.`]), ...new Set(notices)];
  return parts.length === 0 ? undefined : parts.join(" ");
}
