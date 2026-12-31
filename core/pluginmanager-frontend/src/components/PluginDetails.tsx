import React from "react";
import { Disclosure } from "@checkstack/ui";
import type { InstalledPlugin, PluginFeature } from "@checkstack/pluginmanager-common";
import { packageDetailLines } from "./pluginDisplay.logic";
import { PluginProblems } from "./PluginProblems";

/**
 * What is behind a plugin's name: why it does not run, and its package names
 * and versions behind a "Packages" disclosure so the list reads as names, never
 * as npm packages.
 */
export const PluginDetails: React.FC<{ feature: PluginFeature<InstalledPlugin> }> = ({
  feature,
}) => (
  <div className="min-w-0">
    <PluginProblems feature={feature} />
    <Disclosure label="Packages" className="text-xs text-muted-foreground">
      <ul className="mt-1 space-y-0.5">
        {packageDetailLines(feature).map((line) => (
          <li key={line.name} className="[overflow-wrap:anywhere]">
            {line.text}
          </li>
        ))}
      </ul>
    </Disclosure>
  </div>
);
