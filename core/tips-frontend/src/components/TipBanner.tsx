import React from "react";
import { Button, cn } from "@checkstack/ui";
import type { PluginMetadata } from "@checkstack/common";
import { Lightbulb, X } from "lucide-react";
import { useTipState } from "../hooks/useTipState";

export interface TipBannerProps {
  /**
   * The calling plugin's metadata. The plugin's `pluginId` is automatically
   * prepended to `id` to produce the fully-qualified tip identifier —
   * plugins never write the namespace themselves.
   */
  plugin: Pick<PluginMetadata, "pluginId">;
  /** Local tip identifier — the part *after* the plugin's namespace. */
  id: string;
  title: string;
  description?: React.ReactNode;
  action?: {
    label: string;
    onClick: () => void;
  };
  /**
   * Optional hint content rendered immediately to the right of the action
   * button on the same row — useful for short notes that relate to the
   * primary CTA (e.g. "Look for the lightbulb icons elsewhere in the UI").
   * Wraps below the button on narrow viewports.
   */
  actionHint?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}

/**
 * Inline, dismissable callout for use at the top of a page or alongside
 * an empty state. Disappears entirely once dismissed (no anchor remains),
 * which makes it appropriate for "first-time on this page" coaching where
 * there's no ongoing UI element to attach to.
 */
export const TipBanner: React.FC<TipBannerProps> = ({
  plugin,
  id,
  title,
  description,
  action,
  actionHint,
  icon,
  className,
}) => {
  const { isDismissed, isLoading, dismiss } = useTipState({ plugin, id });

  if (isDismissed || isLoading) return null;

  return (
    <div
      className={cn(
        // Porcelain: a flat opaque card. A tip is not a health state, so it
        // carries no status hue or accent stripe, just the neutral lightbulb.
        "relative overflow-hidden rounded-[var(--d-card-r)] border border-border bg-card p-[var(--d-pad)] @container",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span className="hidden size-9 shrink-0 items-center justify-center rounded-md border border-border bg-surface-inset text-muted-foreground @xs:inline-flex">
          {icon ?? <Lightbulb className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">{title}</p>
          {description && (
            <div className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {description}
            </div>
          )}
          {(action || actionHint) && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border/60 pt-3">
              {action ? (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    action.onClick();
                    dismiss();
                  }}
                >
                  {action.label}
                </Button>
              ) : (
                <span />
              )}
              {actionHint && (
                <div className="text-xs text-muted-foreground @md:ml-auto @md:text-right">
                  {actionHint}
                </div>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss tip"
          className="text-muted-foreground hover:text-foreground transition-colors"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
};
