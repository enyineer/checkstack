import React from "react";
import { cn } from "../../utils";
import { Badge } from "../Badge";
import { Button } from "../Button";
import { DynamicIcon, type PluginIcon } from "../DynamicIcon";
import { OptionCard, OptionCardGroup } from "../OptionCard";

/** One connector type the picker offers. */
export interface ConnectorTypeOption {
  id: string;
  /** Display name. */
  label: string;
  /** One line about what the type is. */
  description?: string;
  icon?: PluginIcon;
  /** A short state next to the name, e.g. "Configured" or "Enabled". */
  badge?: string;
  /** Cannot be picked (e.g. already set up and single-instance). */
  disabled?: boolean;
}

export interface ConnectorTypePickerProps {
  options: ReadonlyArray<ConnectorTypeOption>;
  /** The chosen type id; `null` while nothing is chosen. */
  value: string | null;
  /** A card was picked (click, Enter / Space, arrow keys). */
  onValueChange?: (id: string) => void;
  /** Accessible name of the group (default "Type"). */
  ariaLabel?: string;
  /** DOM id of the group, so a save-bar issue can jump to it. */
  id?: string;
  /**
   * The type cannot be chosen any more (editing an existing item): render a
   * compact read-only summary row instead of the cards.
   */
  fixed?: boolean;
  /** Fixed mode only: shows a "Change" button that calls this. */
  onChangeClick?: () => void;
  className?: string;
}

/**
 * The "choose a type" step of a connector setup page: an `OptionCardGroup`
 * of the types (icon, name, one-line description, optional badge). When the type is fixed
 * it is a compact read-only row, with "Change" only if `onChangeClick` is given.
 */
export function ConnectorTypePicker({
  options,
  value,
  onValueChange,
  ariaLabel = "Type",
  id,
  fixed = false,
  onChangeClick,
  className,
}: ConnectorTypePickerProps): React.ReactElement {
  const selectedOption = options.find((option) => option.id === value);

  if (fixed) {
    return (
      <div
        id={id}
        className={cn("flex flex-wrap items-center gap-3 rounded-md border border-border bg-card p-3 text-sm", className)}
      >
        {/* The badge and the button go under the text when it would get too narrow. */}
        <div className="flex min-w-0 flex-1 basis-40 items-center gap-3">
          <DynamicIcon name={selectedOption?.icon} className="h-5 w-5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <span className="font-medium">{selectedOption?.label ?? value ?? "Unknown type"}</span>
            {selectedOption?.description && (
              <span className="block text-xs text-muted-foreground">{selectedOption.description}</span>
            )}
          </div>
        </div>
        {selectedOption?.badge && <Badge variant="secondary">{selectedOption.badge}</Badge>}
        {onChangeClick && (
          <Button variant="secondary" size="sm" onClick={onChangeClick}>
            Change
          </Button>
        )}
      </div>
    );
  }

  return (
    <OptionCardGroup
      {...(id === undefined ? {} : { id })}
      ariaLabel={ariaLabel}
      columns={2}
      value={value}
      onValueChange={(next) => onValueChange?.(next)}
      className={cn("xl:grid-cols-3", className)}
    >
      {options.map((option) => (
        <OptionCard
          key={option.id}
          value={option.id}
          title={option.label}
          description={option.description}
          icon={<DynamicIcon name={option.icon} />}
          badge={option.badge && <Badge variant="secondary">{option.badge}</Badge>}
          disabled={option.disabled}
        />
      ))}
    </OptionCardGroup>
  );
}
