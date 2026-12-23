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
      <div className="space-y-4">
        <h2 className="text-lg font-semibold">Add check item</h2>
        <Spinner label="Loading collectors..." />
      </div>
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
              collector.allowMultiple || alreadyAdded ? (
                <span className="flex gap-1.5">
                  {collector.allowMultiple && (
                    <Badge variant="outline" className="text-[10px]">
                      Multiple
                    </Badge>
                  )}
                  {alreadyAdded && (
                    <Badge variant="secondary" className="text-[10px]">
                      Added
                    </Badge>
                  )}
                </span>
              ) : undefined
            }
          />
        );
      })}
    </OptionCardGroup>
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Add check item</h2>
        <p className="text-sm text-muted-foreground">
          Select a collector to add to this health check.
        </p>
      </div>

      {availableCollectors.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
          <Search className="h-8 w-8 mb-3 opacity-40" />
          <p className="text-sm">No collectors available for this strategy.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {builtInCollectors.length > 0 && (
            <section>
              <Subheading variant="label" className="mb-3">
                Built-in
              </Subheading>
              {renderCollectorCards({ collectors: builtInCollectors, label: "Built-in collectors" })}
            </section>
          )}

          {externalCollectors.length > 0 && (
            <section>
              <Subheading variant="label" className="mb-3">External</Subheading>
              {renderCollectorCards({ collectors: externalCollectors, label: "External collectors" })}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
