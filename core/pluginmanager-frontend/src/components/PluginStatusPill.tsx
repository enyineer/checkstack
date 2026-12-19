import React from "react";
import { StatusBadge } from "@checkstack/ui";
import { presentPluginStatus } from "./pluginDisplay.logic";

/**
 * Where an installed plugin comes from: "runtime" (installed at runtime, can
 * be uninstalled) or "core" (bundled, read-only). A kind, not a health state,
 * so it is a neutral bordered word (Porcelain `StatusBadge`, no glyph).
 */
export const PluginStatusPill: React.FC<{ isUninstallable: boolean }> = ({
  isUninstallable,
}) => {
  const { label } = presentPluginStatus({ isUninstallable });
  return <StatusBadge size="sm" status="neutral" label={label} bordered />;
};
