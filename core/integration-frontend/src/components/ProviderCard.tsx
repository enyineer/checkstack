import { ArrowRight } from "lucide-react";
import { cn, DynamicIcon, usePerformance } from "@checkstack/ui";
import { type PluginIcon } from "@checkstack/common";

export interface ProviderCardProps {
  /** Icon name from the provider definition; falls back to a webhook glyph. */
  icon: PluginIcon | undefined;
  displayName: string;
  description?: string;
  /** How many connections are set up; undefined while it loads or when unreadable. */
  connectionCount?: number;
}

/**
 * A single integration provider tile on the landing grid (Porcelain: a flat,
 * opaque card with a 1px border). Every provider is configurable, so the tile
 * shows a "Manage connections" affordance and a stronger border on hover.
 */
export const ProviderCard = ({
  icon,
  displayName,
  description,
  connectionCount,
}: ProviderCardProps) => {
  const { isLowPower } = usePerformance();
  const iconName: PluginIcon = icon ?? "Webhook";

  return (
    <div
      className={cn(
        "flex h-full flex-col rounded-lg border border-border p-[var(--d-pad)]",
        "bg-card group-hover:border-border-strong",
        !isLowPower && "transition-colors",
      )}
    >
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-md border border-border bg-surface-inset text-muted-foreground">
          <DynamicIcon name={iconName} className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-foreground">
            {displayName}
          </span>
          {description && (
            <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">
              {description}
            </p>
          )}
        </div>
      </div>

      <div className="mt-auto flex items-center justify-between gap-2 pt-4 text-xs">
        <span className="font-medium text-link">
          {connectionCount === 0
            ? "Not connected yet: set up"
            : connectionCount === undefined
              ? "Manage connections"
              : `${connectionCount} ${connectionCount === 1 ? "connection" : "connections"}: manage`}
        </span>
        <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground" />
      </div>
    </div>
  );
};
