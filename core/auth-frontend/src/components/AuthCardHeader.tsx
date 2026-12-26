import React from "react";
import { CardDescription, CardHeader, CardTitle, cn } from "@checkstack/ui";

export interface AuthCardHeaderProps {
  title: string;
  description?: React.ReactNode;
  /** A boxed icon above the title; omit for a title-only header. */
  icon?: React.ReactNode;
  className?: string;
}

/**
 * The heading of every auth card (sign in, register, reset, consent, errors):
 * one centered stack of boxed icon, title and description, so the pages read as
 * one flow instead of five different headers.
 */
export const AuthCardHeader: React.FC<AuthCardHeaderProps> = ({
  title,
  description,
  icon,
  className,
}) => (
  <CardHeader className={cn("flex flex-col items-center space-y-1 text-center", className)}>
    {icon && (
      <div className="mb-2 grid size-12 place-items-center rounded-lg bg-surface-inset">
        {icon}
      </div>
    )}
    <CardTitle headingLevel={1}>{title}</CardTitle>
    {description && <CardDescription>{description}</CardDescription>}
  </CardHeader>
);
