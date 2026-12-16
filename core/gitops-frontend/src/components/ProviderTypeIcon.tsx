import { GitBranch } from "lucide-react";
import { GithubIcon, GitlabIcon, cn } from "@checkstack/ui";

/** The host's logo for the built-in types, a generic branch for any other. */
export const ProviderTypeIcon = ({ type, className }: { type: string; className?: string }) => {
  const classes = cn("w-5 h-5 text-muted-foreground shrink-0", className);
  if (type === "github") return <GithubIcon className={classes} />;
  if (type === "gitlab") return <GitlabIcon className={classes} />;
  return <GitBranch className={classes} />;
};
