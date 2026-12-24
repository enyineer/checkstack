import React, { useMemo } from "react";
import type {
  CollectorConfigEntry,
  CollectorDto,
} from "@checkstack/healthcheck-common";
import {
  Badge,
  OptionCard,
  OptionCardGroup,
  Spinner,
  Subheading,
} from "@checkstack/ui";
import { Search } from "lucide-react";
import { isBuiltInCollector } from "../../hooks/useCollectors";

interface CollectorPickerProps {
  availableCollectors: CollectorDto[];
  configuredCollectors: CollectorConfigEntry[];
  loading: boolean;
  onAdd: (collectorId: string) => void;
  strategyId: string;
}

/**
 * The check items a check of this type can still get. The dialog around it
 * carries the title; an item that is in the check and can be there only once
 * is disabled.
 */
export const CollectorPicker: React.FC<CollectorPickerProps> = ({
  availableCollectors,
  configuredCollectors,
  loading,
  onAdd,
  strategyId,
}) => {
  const configuredIds = useMemo(
    () => new Set(configuredCollectors.map((c) => c.collectorId)),
    [configuredCollectors],
  );

  const builtInCollectors = availableCollectors.filter((c) =>
    isBuiltInCollector(c.id, strategyId),
  );
  const externalCollectors = availableCollectors.filter(
    (c) => !isBuiltInCollector(c.id, strategyId),
  );

  if (loading) {
    return (
      <Spinner label="Loading check items..." />
    );
  }

  const renderCollectorCards = ({
    collectors,
    label,
  }: {
    collectors: CollectorDto[];
    label: string;
  }) => (
    <OptionCardGroup ariaLabel={label} mode="action" columns={2} onAction={onAdd}>
      {collectors.map((collector) => {
        const alreadyAdded = configuredIds.has(collector.id);
        return (
          <OptionCard
            key={collector.id}
            value={collector.id}
            title={collector.displayName}
            description={
              collector.description ? (
                <span className="line-clamp-2">{collector.description}</span>
              ) : undefined
            }
            disabled={alreadyAdded && !collector.allowMultiple}
            badge={
              alreadyAdded ? (
                <Badge variant="secondary" className="text-xs">
                  Added
                </Badge>
              ) : undefined
            }
          />
        );
      })}
    </OptionCardGroup>
  );

  return (
    <div className="space-y-6">
      {availableCollectors.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
          <Search className="h-8 w-8 mb-3 opacity-40" />
          <p className="text-sm">This check type has nothing else to look at.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {builtInCollectors.length > 0 && (
            <section>
              {externalCollectors.length > 0 && (
                <Subheading variant="label" className="mb-3">
                  Of this check type
                </Subheading>
              )}
              {renderCollectorCards({ collectors: builtInCollectors, label: "Of this check type" })}
            </section>
          )}

          {externalCollectors.length > 0 && (
            <section>
              <Subheading variant="label" className="mb-3">Works with this check type too</Subheading>
              {renderCollectorCards({ collectors: externalCollectors, label: "Works with this check type too" })}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
