import React from "react";
import { cn } from "@checkstack/ui";
import { toCapabilityBadges } from "../lib/capabilities";
import { useCapabilityDescriptions } from "../lib/useCapabilityDescriptions";

export interface CapabilityExplainerProps {
  /** The satellite's advertised capability ids. */
  capabilities: string[];
  className?: string;
}

/**
 * Read-only list of what each extra feature does, for the satellite detail /
 * edit surface. Renders a label + one-line explainer per advertised
 * capability; unrecognized ids show their raw id with a generic note so the
 * surface never hides a capability the agent advertised.
 */
export const CapabilityExplainer: React.FC<CapabilityExplainerProps> = ({
  capabilities,
  className,
}) => {
  const described = useCapabilityDescriptions();
  const badges = toCapabilityBadges({ capabilities, described });

  if (badges.length === 0) {
    return (
      <p className={cn("text-xs text-muted-foreground", className)}>
        None. This satellite runs health checks only.
      </p>
    );
  }

  return (
    <ul className={cn("space-y-2", className)}>
      {badges.map((badge) => (
        <li key={badge.id} className="flex flex-col gap-0.5">
          <span className="text-sm font-medium text-foreground">
            {badge.label}
          </span>
          <span className="text-xs text-muted-foreground">
            {badge.description ??
              "Checkstack does not know this feature. The satellite may be newer, or a plugin is missing."}
          </span>
        </li>
      ))}
    </ul>
  );
};
