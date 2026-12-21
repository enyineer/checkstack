import React from "react";
import type { InstalledPlugin, PluginFeature } from "@checkstack/pluginmanager-common";
import { packageDetailLines } from "./pluginDisplay.logic";

/**
 * A plugin feature's product name, with its package names and versions behind
 * a "Details" disclosure so the list reads as names, never as npm packages.
 */
export const FeatureName: React.FC<{ feature: PluginFeature<InstalledPlugin> }> = ({
  feature,
}) => (
  <div className="min-w-0">
    <span className="font-medium text-foreground">{feature.title}</span>
    <details className="text-xs text-muted-foreground">
      <summary className="w-fit cursor-pointer select-none hover:text-foreground">
        Details
      </summary>
      <ul className="mt-1 space-y-0.5">
        {packageDetailLines(feature).map((line) => (
          <li key={line.name} className="break-all">
            {line.kind} package {line.name}, v{line.version || "?"}
          </li>
        ))}
      </ul>
    </details>
  </div>
);
