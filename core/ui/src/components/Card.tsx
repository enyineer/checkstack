import * as React from "react";
import { cn } from "../utils";

export const Card = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      // Porcelain: a flat, opaque surface with a 1px border. Borders, not
      // shadows; only floating layers (menus, dialogs) cast a shadow.
      "rounded-lg border border-border bg-card text-card-foreground",
      className,
    )}
    {...props}
  />
);

export const CardHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col space-y-1 px-4 py-3", className)} {...props} />
);

/**
 * Row layout for card headers with title and actions. Stacks vertically on
 * narrow viewports and switches to a single row at the `sm` breakpoint, so
 * filters and buttons don't get cramped against the title on mobile.
 */
export const CardHeaderRow = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between",
      className,
    )}
    {...props}
  />
);

export interface CardTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {
  /**
   * The heading element, default 3. A card that IS the screen (sign-in,
   * onboarding: no PageHeader around it) passes 1 so the page has its one h1.
   */
  headingLevel?: 1 | 2 | 3;
}

export const CardTitle = ({ className, headingLevel = 3, ...props }: CardTitleProps) => {
  const Heading = `h${headingLevel}` as "h1" | "h2" | "h3";
  return (
    <Heading
      className={cn(
        "text-sm font-bold leading-snug",
        className,
      )}
      {...props}
    />
  );
};

export const CardDescription = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) => (
  <p className={cn("text-sm text-muted-foreground", className)} {...props} />
);

export const CardContent = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("px-4 pb-3", className)} {...props} />
);

export const CardFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex items-center px-4 pb-3", className)} {...props} />
);
