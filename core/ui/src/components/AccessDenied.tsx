import React from "react";
import { ShieldAlert } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "./Card";
import { cn } from "../utils";

export const AccessDenied: React.FC<{
  message?: string;
  className?: string;
}> = ({ message = "You do not have access to this page.", className }) => {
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
          <CardTitle>Access Denied</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">{message}</p>
        </CardContent>
      </Card>
    </div>
  );
};
