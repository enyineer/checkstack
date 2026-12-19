import React from "react";
import { ShieldExclamationPoint} from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  type CardTitleProps,
} from "./Card";
import { cn } from "../utils";

export const AccessDenied: React.FC<{
  message?: string;
  /**
   * A second, short line saying who can get in (e.g. "Only people who can
   * manage secrets can change this. Ask an admin."). Derive it from the gate.
   */
  hint?: string;
  /**
   * Heading level of "Access denied". `h1` when it is the whole screen (the
   * route guard), so the page still has its one h1; the default `h3` sits
   * under a page header that already has it.
   */
  titleAs?: CardTitleProps["as"];
  className?: string;
}> = ({
  message = "You do not have access to this page.",
  hint,
  titleAs,
  className,
}) => {
  return (
    <div
      className={cn(
        "flex items-center justify-center min-h-[50dvh] p-4",
        className
      )}
    >
      <Card className="max-w-md w-full">
        <CardHeader className="flex flex-row items-center gap-4 pb-2">
          <ShieldExclamationPoint className="w-8 h-8 text-status-down-text" aria-hidden="true" />
          <CardTitle as={titleAs}>Access denied</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">{message}</p>
          {hint && <p className="mt-2 text-sm text-muted-foreground">{hint}</p>}
        </CardContent>
      </Card>
    </div>
  );
};
