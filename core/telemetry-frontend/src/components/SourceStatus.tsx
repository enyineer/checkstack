import { countLabel } from "@checkstack/common";
import { Button, Popover, PopoverContent, PopoverTrigger, StatusBadge } from "@checkstack/ui";
import type { TelemetrySource } from "@checkstack/telemetry-common";
import { deriveSourceStatus } from "../lib/source-health.logic";

/**
 * Whether a source works. "Not working" opens the whole error on click: it is
 * often longer than a row, and a phone has no tooltip.
 */
export function SourceStatus({ source }: { source: TelemetrySource }) {
  const { status, label, failures, error } = deriveSourceStatus(source);
  const badge = <StatusBadge status={status} size="sm" label={label} />;
  if (status !== "down") return badge;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="link"
          size="inline"
          aria-label={`${label}: show the error of ${source.name}`}
        >
          {badge}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] space-y-1 text-sm">
        {failures > 0 && (
          <p className="font-medium text-foreground">
            {countLabel({ count: failures, singular: "try", plural: "tries" })} failed in a row
          </p>
        )}
        <p className="max-h-60 overflow-y-auto whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
          {error ?? "The source did not say why."}
        </p>
      </PopoverContent>
    </Popover>
  );
}
