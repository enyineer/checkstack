/**
 * What a color says, for every component of the kit with a `tone` prop. One
 * list, so a tone worked out once fits an `Alert`, a `StatTile` and a toast.
 *
 * - `neutral`: nothing to say; the component's normal color.
 * - `muted`: less than normal: no data, unknown, not running.
 * - `info`: worth reading, nothing to do.
 * - `success`, `warning`, `danger`: good, needs a look, broken or destructive.
 *
 * A component that offers fewer choices narrows it: `Extract<Tone, "neutral" | "danger">`.
 */
export type Tone = "neutral" | "muted" | "info" | "success" | "warning" | "danger";
