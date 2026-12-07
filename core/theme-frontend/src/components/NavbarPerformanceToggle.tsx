import React from "react";
import { Zap, ZapOff } from "lucide-react";
import { useApi } from "@checkstack/frontend-api";
import { authApiRef } from "@checkstack/auth-frontend/api";
import { Button } from "@checkstack/ui";
import { useUiPreferences } from "../hooks/useUiPreferences";

/**
 * Navbar "Reduce motion" toggle for non-logged-in users.
 *
 * Only renders when the user is NOT logged in (logged-in users use the toggle
 * in the UserMenu). Anonymous visitors keep the value in localStorage only.
 */
export const NavbarPerformanceToggle = () => {
  const { reduceMotion, setReduceMotion } = useUiPreferences();
  const authApi = useApi(authApiRef);
  const { data: session, isPending } = authApi.useSession();

  // Don't render while loading session
  if (isPending) {
    return <React.Fragment />;
  }

  // Don't render for logged-in users (they use UserMenu toggle)
  if (session?.user) {
    return <React.Fragment />;
  }

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => setReduceMotion(!reduceMotion)}
      aria-label={reduceMotion ? "Turn off reduce motion" : "Reduce motion"}
      aria-pressed={reduceMotion}
      className="rounded-full"
    >
      {reduceMotion ? (
        <ZapOff className="h-5 w-5 text-muted-foreground" />
      ) : (
        <Zap className="h-5 w-5 text-primary" />
      )}
    </Button>
  );
};
