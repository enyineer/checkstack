import React from "react";
import { ShieldAlert } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "./Card";
import { cn } from "../utils";

export const AccessDenied: React.FC<{
  message?: string;
  /**
   * A second, short line saying who can get in (e.g. "Only people who can
   * manage secrets can change this. Ask an admin."). Derive it from the gate.
   */
  hint?: string;
  className?: string;
}> = ({ message = "You do not have access to this page.", hint, className }) => {
  return (
    <div
      className={cn(
        "flex items-center justify-center min-h-[50vh] p-4",
        className
      )}
    >
      <Card className="max-w-md w-full">
        <CardHeader className="flex flex-row items-center gap-4 pb-2">
          <ShieldAlert className="w-8 h-8 text-status-down-text" aria-hidden="true" />
          <CardTitle>Access denied</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">{message}</p>
          {hint && <p className="mt-2 text-sm text-muted-foreground">{hint}</p>}
        </CardContent>
      </Card>
    </div>
  );
};
