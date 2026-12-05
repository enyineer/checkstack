import React from "react";
import { cn } from "../utils";

interface SectionHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  title: string;
  icon?: React.ReactNode;
  description?: string;
  /** Right-aligned actions (links, buttons) rendered with justify-between. */
  actions?: React.ReactNode;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  icon,
  description,
  actions,
  className,
  ...props
}) => {
  return (
    <div
      className={cn(
        // Wraps the actions under the title when space runs out (e.g. a
        // narrow dashboard widget) instead of squeezing the title.
        "flex flex-wrap items-center gap-x-3 gap-y-1 mb-6",
        actions && "justify-between",
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 items-center gap-2">
        {icon && <div className="shrink-0 text-primary">{icon}</div>}
        <div className="min-w-0">
          <h2 className="truncate text-xl font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          {description && (
            <p className="text-sm text-muted-foreground mt-1">{description}</p>
          )}
        </div>
      </div>
      {actions}
    </div>
  );
};
