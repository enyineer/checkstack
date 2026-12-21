import React from "react";
import { StatusBadge } from "@checkstack/ui";
import { pluginOriginLabel } from "@checkstack/pluginmanager-common";

/**
 * Where an installed plugin comes from: "Installed by you" (added at runtime,
 * can be uninstalled) or "Built in" (part of the release, read-only). A kind,
 * not a health state, so it is a neutral bordered word (no glyph).
 */
export const PluginStatusPill: React.FC<{ isUninstallable: boolean }> = ({
  isUninstallable,
}) => (
  <StatusBadge
    size="sm"
    status="neutral"
    label={pluginOriginLabel({ installedByYou: isUninstallable })}
    bordered
  />
);
