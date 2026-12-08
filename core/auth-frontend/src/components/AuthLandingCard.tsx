import React from "react";
import { Card, cn } from "@checkstack/ui";

export interface AuthLandingCardProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * The shell of the auth-landing surface (Login): a flat Porcelain card (1px
 * border on the opaque surface, no shadow, no gradient) at a fixed reading
 * width. All content lives in {children}.
 */
export const AuthLandingCard: React.FC<AuthLandingCardProps> = ({
  children,
  className,
}) => (
  <Card className={cn("relative w-full max-w-md overflow-hidden", className)}>
    {children}
  </Card>
);
