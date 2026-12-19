import React from "react";
import { Copy, Globe, Lock, ShieldCheck, Users } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { TeamAccessEditor } from "@checkstack/auth-frontend";
import { resolveRoute } from "@checkstack/common";
import {
  dashboardsResourceTypes,
  dashboardsRoutes,
  type DashboardVisibility,
} from "@checkstack/dashboards-common";
import { Button, Checkbox, cn, toastSuccess, useToast, Label } from "@checkstack/ui";
import { PublicAccessWarning } from "./PublicAccessWarning";

const VISIBILITY_OPTIONS: Array<{
  id: DashboardVisibility;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: "team",
    label: "Only its teams",
    description: "Private to the teams with access below.",
    icon: Lock,
  },
  {
    id: "authenticated",
    label: "Everyone signed in",
    description: "Any signed-in user who may view dashboards.",
    icon: Users,
  },
  {
    id: "roles",
    label: "Specific roles",
    description: "Signed-in users holding one of the chosen roles.",
    icon: ShieldCheck,
  },
  {
    id: "public",
    label: "Public",
    description: "Anyone with the link, without signing in.",
    icon: Globe,
  },
];

/** Role checkboxes; needs the permission to list roles. */
const RolePicker: React.FC<{
  value: string[];
  onChange: (roleIds: string[]) => void;
}> = ({ value, onChange }) => {
  const authClient = usePluginClient(AuthApi);
  const read = authClient.getRoles.useGatedQuery({});
  if (read.state === "loading") {
    return <p className="text-xs text-muted-foreground">Loading roles…</p>;
  }
  if (read.state === "error") {
    return (
      <p className="text-xs text-muted-foreground">
        Roles could not be loaded.{" "}
        <button
          type="button"
          className="text-link underline-offset-2 hover:underline"
          onClick={() => void read.refetch()}
        >
          Retry
        </button>
      </p>
    );
  }
  if (read.state !== "ready") {
    return (
      <p className="text-xs text-muted-foreground">
        You need permission to list roles to choose them here.
      </p>
    );
  }
  const data = read.data;
  return (
    <div className="grid gap-1.5 sm:grid-cols-2">
      {data.map((role) => (
        <Label key={role.id} className="font-normal leading-normal flex items-center gap-2 text-sm">
          <Checkbox
            checked={value.includes(role.id)}
            onCheckedChange={(checked) =>
              onChange(checked ? [...value, role.id] : value.filter((id) => id !== role.id))
            }
          />
          {role.name}
        </Label>
      ))}
    </div>
  );
};

/**
 * Who can view a dashboard: its teams always can; the visibility decides who
 * else. Team grants are managed with the platform's team access editor once
 * the dashboard exists.
 */
export const SharingSection: React.FC<{
  dashboardId: string;
  visibility: DashboardVisibility;
  visibleRoleIds: string[];
  onChange: (next: { visibility: DashboardVisibility; visibleRoleIds: string[] }) => void;
  /** Data sources the panels use, to warn about what guests could not see. */
  dataSourceIds?: string[];
}> = ({ dashboardId, visibility, visibleRoleIds, onChange, dataSourceIds = [] }) => {
  const toast = useToast();
  const publicUrl =
    dashboardId === ""
      ? null
      : `${globalThis.location.origin}${resolveRoute(dashboardsRoutes.routes.publicView, { dashboardId })}`;
  return (
    <div className="space-y-3 rounded-lg border border-border bg-surface-inset p-3">
      <div>
        <p className="text-sm font-medium">Who can view</p>
        <p className="text-xs text-muted-foreground">
          Panels always load with each viewer&apos;s own permissions.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Who can view">
        {VISIBILITY_OPTIONS.map((option) => {
          const selected = option.id === visibility;
          const Icon = option.icon;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange({ visibility: option.id, visibleRoleIds })}
              className={cn(
                "flex items-start gap-2 rounded-md border bg-card p-2.5 text-left",
                selected ? "border-primary ring-1 ring-primary" : "border-border hover:border-primary/50",
              )}
            >
              <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", selected ? "text-primary" : "text-muted-foreground")} />
              <span>
                <span className="block text-sm font-medium">{option.label}</span>
                <span className="block text-xs text-muted-foreground">{option.description}</span>
              </span>
            </button>
          );
        })}
      </div>
      {visibility === "roles" && (
        <RolePicker
          value={visibleRoleIds}
          onChange={(roleIds) => onChange({ visibility, visibleRoleIds: roleIds })}
        />
      )}
      {visibility === "public" && publicUrl && (
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded bg-card px-2 py-1 text-xs">{publicUrl}</code>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              void navigator.clipboard.writeText(publicUrl).then(() => {
                toastSuccess(toast, "Public link copied");
              });
            }}
          >
            <Copy className="h-4 w-4" />
            Copy link
          </Button>
        </div>
      )}
      <PublicAccessWarning visibility={visibility} dataSourceIds={dataSourceIds} />
      {dashboardId !== "" && (
        <TeamAccessEditor
          resourceType={dashboardsResourceTypes.dashboard}
          resourceId={dashboardId}
          compact
        />
      )}
    </div>
  );
};
