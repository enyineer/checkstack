import React from "react";
import { RotateCcw } from "lucide-react";
import { Button, SettingsSection, useToast } from "@checkstack/ui";
import { useResetAllTips } from "../hooks/useResetAllTips";

/**
 * Settings > Appearance > Tips (contributed to the theme plugin's page):
 * bring back every coaching tip the user dismissed.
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
      <Button
        type="button"
        variant="outline"
        disabled={isResetting}
        onClick={() => {
          resetAll();
          toast.success("Tips will show again");
        }}
      >
        <RotateCcw className="h-4 w-4" />
        Show tips again
      </Button>
    </SettingsSection>
  );
}
