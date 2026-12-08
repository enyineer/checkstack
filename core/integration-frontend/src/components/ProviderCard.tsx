import { ArrowRight } from "lucide-react";
import {
  cn,
  DynamicIcon,
  usePerformance,
  type LucideIconName,
} from "@checkstack/ui";

export interface ProviderCardProps {
  /** Icon name from the provider definition; falls back to a webhook glyph. */
  icon: string | undefined;
  displayName: string;
  description?: string;
  /** Whether the provider exposes a connection schema (is configurable). */
  actionable: boolean;
}

/**
 * A single integration provider tile on the landing grid (Porcelain: a flat,
 * opaque card with a 1px border). Configurable providers show a "Manage
 * connections" affordance and a stronger border on hover; providers without a
 * connection schema sit on the inset surface with a muted "No connections"
 * note, so they read as inert without fading the whole tile.
 */
export const ProviderCard = ({
  icon,
  displayName,
  description,
  actionable,
}: ProviderCardProps) => {
  const { isLowPower } = usePerformance();
  // `icon` is a free-form string from the provider schema; bridge it to the
  // DynamicIcon name union the same way the rest of the integration UI does.
  const iconName = (icon as LucideIconName) ?? "Webhook";

  return (
    <div
      className={cn(
        "flex h-full flex-col rounded-lg border border-border p-[var(--d-pad)]",
        actionable
          ? "bg-card group-hover:border-border-strong"
          : "bg-surface-inset",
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
            <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
              {description}
            </p>
          )}
        </div>
      </div>

      <div className="mt-auto flex items-center justify-between gap-2 pt-4 text-xs">
        {actionable ? (
          <>
            <span className="font-medium text-link">Manage connections</span>
            <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground" />
          </>
        ) : (
          <span className="text-muted-foreground">No connections</span>
        )}
      </div>
    </div>
  );
};
