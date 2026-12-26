import { GitBranch } from "lucide-react";
import type { PluginIcon } from "@checkstack/common";
import { DynamicIcon, cn } from "@checkstack/ui";

/**
 * The host's icon, as its provider type declares it (`icon` on the type; a
 * lucide icon or a brand mark the UI ships). A type that declares none, or one
 * that is no longer installed, gets a generic branch.
 */
export const ProviderTypeIcon = ({ icon, className }: { icon?: PluginIcon; className?: string }) => (
  <DynamicIcon
    name={icon}
    fallback={GitBranch}
    className={cn("w-5 h-5 text-muted-foreground shrink-0", className)}
  />
);
