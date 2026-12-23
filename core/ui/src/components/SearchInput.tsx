import * as React from "react";
import { Search, X } from "lucide-react";
import { cn, type ControlSize, touchTarget } from "../utils";
import { Input } from "./Input";

export interface SearchInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "value" | "onChange" | "type" | "aria-label"
  > {
  value: string;
  onValueChange: (value: string) => void;
  /** Accessible name. Required: a search field has no visible label. */
  ariaLabel: string;
  /** `sm`: the dense height for toolbars and filter bars. */
  controlSize?: ControlSize;
  /** Called after the clear button empties the field (default: just clears). */
  onClear?: () => void;
  /** Class for the wrapper (width, margin). */
  className?: string;
}

/**
 * The one search field: a leading magnifier, the shared `Input`, and a clear
 * button once there is text (Escape clears too). Owns the icon offset and the
 * padding so every search box in the product looks and behaves the same.
 */
export const SearchInput = React.forwardRef<HTMLInputElement, SearchInputProps>(
  (
    { value, onValueChange, ariaLabel, controlSize, onClear, className, placeholder = "Search", ...rest },
    ref,
  ) => {
    const clear = () => {
      onValueChange("");
      onClear?.();
    };
    return (
      <div className={cn("relative", className)}>
        <Search
          aria-hidden
          className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          {...rest}
          ref={ref}
          type="text"
          role="searchbox"
          aria-label={ariaLabel}
          placeholder={placeholder}
          controlSize={controlSize}
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={(event) => {
            rest.onKeyDown?.(event);
            if (event.key === "Escape" && value !== "") {
              event.preventDefault();
              clear();
            }
          }}
          className="pl-8 pr-8"
        />
        {value !== "" && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={clear}
            className={cn(
              "absolute right-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:right-0",
              touchTarget,
            )}
          >
            <X aria-hidden className="size-3.5" />
          </button>
        )}
      </div>
    );
  },
);
SearchInput.displayName = "SearchInput";
