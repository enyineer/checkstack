import React from "react";
import { Button, DynamicIcon } from "@checkstack/ui";
import type { PluginIcon } from "@checkstack/common";

interface SocialProviderButtonProps {
  label: string;
  /** Shown instead of the default "Continue with <label>" when the method cannot be started here. */
  unavailable?: boolean;
  icon?: PluginIcon;
  onClick: () => void;
}

export const SocialProviderButton: React.FC<SocialProviderButtonProps> = ({
  label,
  unavailable = false,
  icon,
  onClick,
}) => {
  return (
    <Button
      type="button"
      variant="secondary"
      className="w-full"
      disabled={unavailable}
      onClick={onClick}
    >
      <DynamicIcon name={icon} className="h-4 w-4" />
      <span className="ml-2">
        {unavailable ? `${label} (not available in this app)` : `Continue with ${label}`}
      </span>
    </Button>
  );
};
