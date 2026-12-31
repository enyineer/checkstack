/**
 * Talking to a core released before 1.0.
 *
 * Core and satellites are updated independently, so an updated satellite may
 * meet an old core. 1.0 qualified the capability kinds on the wire with their
 * plugin (`logstream` became `logstream.forward`); an old core routes by the
 * short kind and drops anything else. A core that announces no protocol version
 * in `authenticated` is such a core, and gets the kinds it knows.
 */
const PRE_VERSIONING_KINDS: Readonly<Record<string, string>> = {
  "logstream.forward": "logstream",
  "metricstream.forward": "metricstream",
  "tracestream.forward": "tracestream",
  "telemetry.pull": "telemetry-pull",
};

/** The kind an old core knows a capability by. */
export function toPreVersioningKind({ kind }: { kind: string }): string {
  return PRE_VERSIONING_KINDS[kind] ?? kind;
}

/** The current kind of a `capability_config` an old core pushed. */
export function fromPreVersioningKind({ kind }: { kind: string }): string {
  return (
    Object.entries(PRE_VERSIONING_KINDS).find(([, old]) => old === kind)?.[0] ?? kind
  );
}
