import React from "react";
import { Check } from "lucide-react";
import { cn, focusRing } from "../../utils";
import { Badge } from "../Badge";
import { Button } from "../Button";
import { DynamicIcon, type PluginIcon } from "../DynamicIcon";
import { nextRadioIndex, tabStopIndex } from "./connector-type-picker.logic";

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
  onSelect?: (id: string) => void;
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
  onChange?: () => void;
  className?: string;
}

/** Selected is shown by border colour, ring and a check - never by weight or size. */
function TypeCard({
  option,
  selected,
  tabStop,
  onPick,
  refCallback,
  onKeyDown,
}: {
  option: ConnectorTypeOption;
  selected: boolean;
  tabStop: boolean;
  onPick: () => void;
  refCallback: (element: HTMLButtonElement | null) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      ref={refCallback}
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={option.disabled}
      tabIndex={tabStop ? 0 : -1}
      onClick={onPick}
      onKeyDown={onKeyDown}
      className={cn(
        focusRing,
        "flex items-start gap-3 rounded-md border bg-card p-3 text-left text-sm",
        selected ? "border-primary ring-1 ring-primary" : "border-border hover:bg-hover",
        option.disabled && "cursor-not-allowed opacity-50 hover:bg-card",
      )}
    >
      <DynamicIcon name={option.icon} className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{option.label}</span>
          {option.badge && <Badge variant="secondary">{option.badge}</Badge>}
        </span>
        {option.description && (
          <span className="mt-0.5 block text-xs text-muted-foreground">{option.description}</span>
        )}
      </span>
      {/* The check's slot is always there, so selecting never moves the text. */}
      <span aria-hidden className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-primary">
        {selected && <Check className="size-4" />}
      </span>
    </button>
  );
}

/**
 * The "choose a type" step of a connector setup page: a radiogroup of cards
 * (icon, name, one-line description, optional badge). Arrow keys move and
 * select, Home / End jump, one card is the tab stop. When the type is fixed
 * it is a compact read-only row, with "Change" only if `onChange` is given.
 */
export function ConnectorTypePicker({
  options,
  value,
  onSelect,
  ariaLabel = "Type",
  id,
  fixed = false,
  onChange,
  className,
}: ConnectorTypePickerProps): React.ReactElement {
  const refs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const selectedOption = options.find((option) => option.id === value);

  if (fixed) {
    return (
      <div
        id={id}
        className={cn("flex items-center gap-3 rounded-md border border-border bg-card p-3 text-sm", className)}
      >
        <DynamicIcon name={selectedOption?.icon} className="h-5 w-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <span className="font-medium">{selectedOption?.label ?? value ?? "Unknown type"}</span>
          {selectedOption?.description && (
            <span className="block text-xs text-muted-foreground">{selectedOption.description}</span>
          )}
        </div>
        {selectedOption?.badge && <Badge variant="secondary">{selectedOption.badge}</Badge>}
        {onChange && (
          <Button variant="secondary" size="sm" onClick={onChange}>
            Change
          </Button>
        )}
      </div>
    );
  }

  const disabled = options.map((option) => option.disabled === true);
  const selectedIndex = options.findIndex((option) => option.id === value);
  const stop = tabStopIndex({ selected: selectedIndex, disabled });

  const onKeyDown = (index: number) => (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const target = nextRadioIndex({ key: event.key, current: index, disabled });
    if (target === undefined) return;
    event.preventDefault();
    const option = options[target];
    if (!option) return;
    refs.current[target]?.focus();
    onSelect?.(option.id);
  };

  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn("grid gap-2 sm:grid-cols-2 xl:grid-cols-3", className)}
    >
      {options.map((option, index) => (
        <TypeCard
          key={option.id}
          option={option}
          selected={option.id === value}
          tabStop={index === stop}
          onPick={() => onSelect?.(option.id)}
          refCallback={(element) => {
            refs.current[index] = element;
          }}
          onKeyDown={onKeyDown(index)}
        />
      ))}
    </div>
  );
}
