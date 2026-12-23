import React from "react";
import { Disclosure } from "@checkstack/ui";
import type { InstalledPlugin, PluginFeature } from "@checkstack/pluginmanager-common";
import { packageDetailLines } from "./pluginDisplay.logic";
import { PluginProblems } from "./PluginProblems";

/**
 * A plugin feature's product name, with its package names and versions behind
 * a "Details" disclosure so the list reads as names, never as npm packages.
 */
export const FeatureName: React.FC<{ feature: PluginFeature<InstalledPlugin> }> = ({
  feature,
}) => (
  <div className="min-w-0">
    <span className="font-medium text-foreground">{feature.title}</span>
    <PluginProblems feature={feature} />
    <Disclosure label="Details" className="text-xs text-muted-foreground">
      <ul className="mt-1 space-y-0.5">
        {packageDetailLines(feature).map((line) => (
          <li key={line.name} className="[overflow-wrap:anywhere]">
            {line.kind} package {line.name}, v{line.version || "?"}
          </li>
        ))}
      </ul>
    </Disclosure>
  </div>
);
