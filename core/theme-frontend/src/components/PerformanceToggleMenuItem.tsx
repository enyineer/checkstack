import { Zap, ZapOff } from "lucide-react";
import { Toggle } from "@checkstack/ui";
import { useUiPreferences } from "../hooks/useUiPreferences";

/**
 * "Reduce motion" toggle for the UserMenu. Turns off animations, blurs and
 * transitions. Saved to the server for signed-in users (see
 * {@link useUiPreferences}).
 */
export const PerformanceToggleMenuItem = () => {
  const { reduceMotion, setReduceMotion, prefersReducedMotion } =
    useUiPreferences();

  return (
    <div className="flex items-center justify-between w-full px-4 py-2 text-sm text-popover-foreground hover:bg-accent hover:text-accent-foreground rounded-sm transition-colors">
      <div className="flex flex-col flex-1 items-start">
        <div className="flex items-center w-full">
          {reduceMotion ? (
            <ZapOff className="h-4 w-4 text-muted-foreground shrink-0 mr-3" />
          ) : (
            <Zap className="h-4 w-4 text-primary shrink-0 mr-3" />
          )}
          <span className="flex-1 text-left">Reduce motion</span>
        </div>
        <span className="text-[10px] text-muted-foreground mt-1 leading-tight text-left pl-7">
          {prefersReducedMotion
            ? "Already on: your system asks for reduced motion"
            : "Turns off animations and blurs"}
        </span>
      </div>
      <div className="ml-2 shrink-0 flex items-center">
        <Toggle
          checked={reduceMotion}
          onCheckedChange={(checked) => setReduceMotion(checked)}
          aria-label="Reduce motion"
        />
      </div>
    </div>
  );
};
