import { Badge } from "@checkstack/ui";
import type {
  SourceBinding,
  TelemetrySignal,
} from "@checkstack/telemetry-common";
import { bindingSummaryText } from "../lib/binding-editor.logic";

export interface SourceBindingsSummaryProps {
  bindings: SourceBinding[];
  /**
   * Resolved stream names per signal from the read DTO. A signal maps to null
   * when the bound stream no longer resolves (deleted, or its sink is not
   * installed).
   */
  bindingStreamNames?: Partial<Record<TelemetrySignal, string | null>>;
}

/**
 * Where a source's data goes: one badge per kind of data with the stream's name
 * when it is known. The tooltip says the same as a sentence.
 */
export function SourceBindingsSummary({
  bindings,
  bindingStreamNames,
}: SourceBindingsSummaryProps) {
  if (bindings.length === 0) {
    return <span className="text-xs text-muted-foreground">No stream</span>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {bindings.map((binding) => {
        const { primary, secondary, title } = bindingSummaryText({
          binding,
          streamName: bindingStreamNames?.[binding.signal],
        });
        return (
          <Badge key={binding.signal} variant="secondary" title={title}>
            {primary}
            {secondary && (
              <span className="ml-1 text-muted-foreground">{secondary}</span>
            )}
          </Badge>
        );
      })}
    </div>
  );
}
