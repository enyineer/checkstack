import React from "react";
import { cn, focusRing, touchTargetSmall } from "../utils";

export interface LocaleTabItem {
  /** Locale code ("en", "pt-BR"). */
  code: string;
  /** Name people read ("English"). */
  label: string;
  /** The text of this locale is missing or incomplete: marks the tab. */
  incomplete?: boolean;
}

export interface LocaleTabsProps {
  locales: readonly LocaleTabItem[];
  value: string;
  onValueChange: (code: string) => void;
  /** Names the strip for assistive technology. */
  ariaLabel?: string;
  className?: string;
}

/**
 * The language strip of an editor whose texts exist once per language. Today
 * a product may offer a single language: the strip still renders (one tab) so
 * the editor is built for more, and adding a language is content, not layout.
 * Arrow keys move between tabs.
 */
export function LocaleTabs({
  locales,
  value,
  onValueChange,
  ariaLabel = "Language",
  className,
}: LocaleTabsProps): React.ReactElement {
  const refs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const move = (index: number, by: number) => {
    const next = (index + by + locales.length) % locales.length;
    const target = locales[next];
    if (!target) return;
    onValueChange(target.code);
    refs.current[next]?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex max-w-full min-w-0 gap-1 overflow-x-auto rounded-md border border-border bg-card p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {locales.map((locale, index) => {
        const selected = locale.code === value;
        return (
          <button
            key={locale.code}
            ref={(element) => {
              refs.current[index] = element;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onValueChange(locale.code)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") move(index, 1);
              else if (event.key === "ArrowLeft") move(index, -1);
              else return;
              event.preventDefault();
            }}
            className={cn(
              focusRing,
              touchTargetSmall,
              "shrink-0 whitespace-nowrap rounded px-3 py-1 text-sm",
              selected
                ? "bg-hover font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {locale.label}
            {locale.incomplete && (
              <span
                className="ml-1.5 text-status-down-text"
                title="Text missing"
                aria-label="text missing"
              >
                *
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
