import * as React from "react";
import { Search, X } from "lucide-react";
import { cn, type ControlSize, focusRing, touchTarget } from "../utils";
import { Input } from "./Input";

export interface SearchInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "value" | "onChange" | "type" | "aria-label" | "placeholder"
  > {
  value: string;
  onValueChange: (value: string) => void;
  /**
   * What is searched, in the plural: "systems". The field words the rest
   * ("Search systems"), as placeholder and as accessible name.
   */
  what: string;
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
    { value, onValueChange, what, controlSize, onClear, className, ...rest },
    ref,
  ) => {
    const clear = () => {
      onValueChange("");
      onClear?.();
    };
    return (
      <div className={cn("relative", className)}>
        <Input
          leadingIcon={<Search />}
          {...rest}
          ref={ref}
          type="text"
          role="searchbox"
          aria-label={`Search ${what}`}
          // ui-kit-allow: search-words the field that writes these words
          placeholder={`Search ${what}`}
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
          className="pr-8"
        />
        {value !== "" && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={clear}
            className={cn(
              "absolute right-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:bg-hover hover:text-foreground [@media(pointer:coarse)]:right-0",
              focusRing,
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
