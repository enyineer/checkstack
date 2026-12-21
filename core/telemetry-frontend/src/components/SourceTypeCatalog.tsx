import { Badge, DynamicIcon, cn, type LucideIconName } from "@checkstack/ui";
import { Check, ChevronRight } from "lucide-react";
import type { SourceTypeDescriptor } from "@checkstack/telemetry-common";

export interface SourceTypeCatalogProps {
  sourceTypes: SourceTypeDescriptor[];
  onSelect: (descriptor: SourceTypeDescriptor) => void;
  /** The picked type, highlighted (and announced as pressed). */
  selectedId?: string | null;
  disabled?: boolean;
}

/**
 * The source editor's type picker: a grid of the contributed source types
 * (filtered to the embedding stream's signal when opened from a stream). Each
 * card shows the type's icon, name, description and the modes / signals it
 * supports; the picked one is highlighted.
 */
const SIGNAL_GROUPS: ReadonlyArray<{ signal: string; heading: string }> = [
  { signal: "logs", heading: "Logs" },
  { signal: "metrics", heading: "Metrics" },
  { signal: "traces", heading: "Traces" },
];

/**
 * Group source types under Logs / Metrics / Traces by their first signal, in
 * that order; a type with an unknown signal lands in a trailing "Other" group.
 */
export function groupSourceTypesBySignal({
  sourceTypes,
}: {
  sourceTypes: SourceTypeDescriptor[];
}): Array<{ heading: string; items: SourceTypeDescriptor[] }> {
  const known = new Set(SIGNAL_GROUPS.map((group) => group.signal));
  const groups = SIGNAL_GROUPS.map(({ signal, heading }) => ({
    heading,
    items: sourceTypes.filter((type) => type.signals[0] === signal),
  }));
  groups.push({
    heading: "Other",
    items: sourceTypes.filter((type) => !known.has(type.signals[0] ?? "")),
  });
  return groups.filter((group) => group.items.length > 0);
}

export function SourceTypeCatalog({
  sourceTypes,
  onSelect,
  selectedId,
  disabled,
}: SourceTypeCatalogProps) {
  const groups = groupSourceTypesBySignal({ sourceTypes });
  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <section key={group.heading} className="space-y-2">
          {groups.length > 1 && (
            <h3 className="text-sm font-semibold text-muted-foreground">
              {group.heading}
            </h3>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {group.items.map((type) => {
        const selected = type.id === selectedId;
        return (
        <button
          key={type.id}
          type="button"
          aria-pressed={selected}
          disabled={disabled}
          onClick={() => onSelect(type)}
          className={cn(
            "group flex items-start gap-3 rounded-lg border bg-card p-3 text-left",
            selected ? "border-primary ring-1 ring-primary" : "border-border",
            "hover:border-primary/60 hover:bg-accent/50 disabled:opacity-60",
            "focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-surface-inset text-foreground">
            <DynamicIcon
              // `icon` is a free-form string from the descriptor; bridge it to
              // the lucide name type the same way other catalogs do.
              name={(type.icon as LucideIconName | undefined) ?? undefined}
              className="size-5"
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className="truncate font-medium text-foreground">
                {type.displayName}
              </span>
              {selected ? (
                <Check className="size-4 shrink-0 text-primary" aria-hidden />
              ) : (
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground"
                  aria-hidden
                />
              )}
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground line-clamp-2">
              {type.description}
            </span>
            <span className="mt-2 flex flex-wrap gap-1">
              {type.modes.map((mode) => (
                <Badge key={mode} variant="secondary" className="capitalize">
                  {mode}
                </Badge>
              ))}
              {groups.length === 1 &&
                type.signals.map((signal) => (
                  <Badge key={signal} variant="outline" className="capitalize">
                    {signal}
                  </Badge>
                ))}
            </span>
          </span>
        </button>
        );
      })}
          </div>
        </section>
      ))}
    </div>
  );
}
