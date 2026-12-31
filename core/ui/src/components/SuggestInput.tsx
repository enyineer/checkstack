import React from "react";
import { cn } from "../utils";
import { Input, type InputProps } from "./Input";
import { Popover, PopoverAnchor, PopoverContent } from "./Popover";
import { filterSuggestions, moveActive } from "./SuggestInput.logic";

export interface SuggestInputProps
  extends Omit<InputProps, "value" | "onChange" | "list" | "role"> {
  value: string;
  onValueChange: (value: string) => void;
  /** Values offered while typing. Any other text is still accepted. */
  suggestions: readonly string[];
}

/**
 * A free-text field with a list of suggestions (header names, units). The
 * replacement for a native `<datalist>`, whose browser-drawn arrow and height
 * break form alignment. It is an `Input`, so it shares the control height.
 */
export const SuggestInput = React.forwardRef<HTMLInputElement, SuggestInputProps>(
  ({ value, onValueChange, suggestions, onKeyDown, onFocus, onBlur, className, ...rest }, ref) => {
    const listId = React.useId();
    const [open, setOpen] = React.useState(false);
    const [active, setActive] = React.useState(-1);
    const options = React.useMemo(
      () => filterSuggestions({ suggestions, query: value }),
      [suggestions, value],
    );
    const showList = open && options.length > 0;

    const pick = (option: string) => {
      onValueChange(option);
      setOpen(false);
      setActive(-1);
    };

    return (
      <Popover open={showList} onOpenChange={(next) => !next && setOpen(false)}>
        <PopoverAnchor asChild>
          <Input
            {...rest}
            ref={ref}
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            value={value}
            className={className}
            onChange={(event) => {
              onValueChange(event.target.value);
              setOpen(true);
              setActive(-1);
            }}
            onFocus={(event) => {
              setOpen(true);
              onFocus?.(event);
            }}
            onBlur={(event) => {
              setOpen(false);
              onBlur?.(event);
            }}
            onKeyDown={(event) => {
              onKeyDown?.(event);
              if (event.defaultPrevented) return;
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setOpen(true);
                setActive((current) =>
                  moveActive({
                    active: current,
                    count: options.length,
                    direction: event.key === "ArrowDown" ? "down" : "up",
                  }),
                );
              } else if (event.key === "Enter" && showList && active >= 0) {
                event.preventDefault();
                pick(options[active]!);
              } else if (event.key === "Escape" && showList) {
                event.preventDefault();
                setOpen(false);
              }
            }}
          />
        </PopoverAnchor>
        {showList && (
          <PopoverContent
            align="start"
            sideOffset={4}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
            className="max-h-56 w-[var(--radix-popover-trigger-width)] overflow-y-auto border-border-strong bg-card p-1"
          >
            <ul id={listId} role="listbox">
              {options.map((option, index) => (
                // clickable-ok: listbox option driven by the combobox input (aria-activedescendant); the input owns the keyboard
                <li
                  key={option}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === active}
                  tabIndex={-1}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(option)}
                  // `mousemove`, not `mouseenter` (see ResourcePicker).
                  onMouseMove={() => setActive(index)}
                  className={cn(
                    "cursor-pointer truncate rounded-sm px-2 py-1.5 text-sm [@media(pointer:coarse)]:leading-8",
                    index === active && "bg-hover",
                  )}
                >
                  {option}
                </li>
              ))}
            </ul>
          </PopoverContent>
        )}
      </Popover>
    );
  },
);
SuggestInput.displayName = "SuggestInput";
