import React from "react";
import { Lightbulb, MousePointerClick, RotateCcw } from "lucide-react";
import { Button, SettingsSection, useToast } from "@checkstack/ui";
import { useResetAllTips } from "../hooks/useResetAllTips";

/**
 * The two in-app coaching conventions, taught once here instead of per page:
 * the lightbulb (concept tip) and the native tooltip (affordance hint).
 */
function ConventionLegend(): React.ReactElement {
  return (
    <ul className="flex flex-col gap-1.5 text-sm text-muted-foreground">
      <li className="flex items-start gap-2">
        <Lightbulb className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          <strong className="font-medium text-foreground">Lightbulb</strong>:
          click it for a short explanation of a concept.
        </span>
      </li>
      <li className="flex items-start gap-2">
        <MousePointerClick
          className="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <span>
          <strong className="font-medium text-foreground">Tooltip</strong>:
          hover a control for a hint about what it does.
        </span>
      </li>
    </ul>
  );
}

/**
 * Settings > Appearance > Tips (contributed to the theme plugin's page):
 * explains the coaching conventions and brings back every tip the user
 * dismissed.
 */
export function TipsSettingsSection(): React.ReactElement {
  const { resetAll, isResetting } = useResetAllTips();
  const toast = useToast();
  return (
    <SettingsSection
      id="tips"
      title="Tips"
      description="Tips explain a concept the first time you see it. Dismissed tips stay hidden until you show them again."
    >
      <div className="flex flex-col gap-4">
        <ConventionLegend />
        <div>
          <Button
            type="button"
            variant="secondary"
            disabled={isResetting}
            onClick={() => {
              resetAll();
              toast.success("Tips will show again.");
            }}
          >
            <RotateCcw className="h-4 w-4" />
            Show tips again
          </Button>
        </div>
      </div>
    </SettingsSection>
  );
}
