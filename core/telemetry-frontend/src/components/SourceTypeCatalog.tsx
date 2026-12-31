import {
  Badge,
  DynamicIcon,
  OptionCard,
  OptionCardGroup,
  Subheading,
} from "@checkstack/ui";
import { type LucideIconName } from "@checkstack/common";
import type { SourceTypeDescriptor } from "@checkstack/telemetry-common";
import { signalLabel } from "../lib/binding-editor.logic";
import { ingestModeLabels } from "../lib/source-editor.logic";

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
 * card shows the type's icon, name, whole description, who does the work
 * ("Checkstack fetches it") and what it brings; the picked one is highlighted.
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
            <Subheading headingLevel={3} variant="label">
              {group.heading}
            </Subheading>
          )}
          <OptionCardGroup
            ariaLabel={`${group.heading} source types`}
            columns={2}
            // Only the group holding the pick carries a value, so every other
            // group keeps its cards reachable by keyboard.
            value={
              group.items.some((type) => type.id === selectedId)
                ? (selectedId ?? null)
                : null
            }
            onValueChange={(id) => {
              const type = group.items.find((candidate) => candidate.id === id);
              if (type) onSelect(type);
            }}
          >
            {group.items.map((type) => (
              <OptionCard
                key={type.id}
                value={type.id}
                disabled={disabled}
                icon={
                  <DynamicIcon
                    // `icon` is a free-form string from the descriptor; bridge it
                    // to the lucide name type the same way other catalogs do.
                    name={(type.icon as LucideIconName | undefined) ?? undefined}
                    className="size-5"
                  />
                }
                title={type.displayName}
                description={
                  <>
                    <span className="block">{type.description}</span>
                    <span className="mt-2 flex flex-wrap gap-1">
                      {ingestModeLabels(type).map((label) => (
                        <Badge key={label} variant="secondary">
                          {label}
                        </Badge>
                      ))}
                      {groups.length === 1 &&
                        type.signals.map((signal) => (
                          <Badge key={signal} variant="outline">
                            {signalLabel(signal)}
                          </Badge>
                        ))}
                    </span>
                  </>
                }
              />
            ))}
          </OptionCardGroup>
        </section>
      ))}
    </div>
  );
}
