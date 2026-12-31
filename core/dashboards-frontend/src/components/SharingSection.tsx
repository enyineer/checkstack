import React from "react";
import { Globe, Lock, ShieldCheck, Users } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { TeamAccessEditor } from "@checkstack/auth-frontend";
import { resolveRoute } from "@checkstack/common";
import {
  dashboardsResourceTypes,
  dashboardsRoutes,
  type DashboardVisibility,
} from "@checkstack/dashboards-common";
import {
  Checkbox,
  CopyButton,
  InlineCode,
  Label,
  OptionCard,
  OptionCardGroup,
  Panel,
  QueryErrorState,
  Spinner,
} from "@checkstack/ui";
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
    return <Spinner label="Loading roles…" />;
  }
  if (read.state === "error") {
    return (
      <QueryErrorState
        compact
        resource="roles"
        error={read.error}
        onRetry={() => void read.refetch()}
        className="text-xs"
      />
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
  const publicUrl =
    dashboardId === ""
      ? null
      : `${globalThis.location.origin}${resolveRoute(dashboardsRoutes.routes.publicView, { dashboardId })}`;
  return (
    <Panel surface="inset" className="space-y-3">
      <div>
        <p className="text-sm font-medium">Who can view</p>
        <p className="text-xs text-muted-foreground">
          Panels always load with each viewer&apos;s own permissions.
        </p>
      </div>
      <OptionCardGroup
        ariaLabel="Who can view"
        columns={2}
        value={visibility}
        onValueChange={(next) =>
          onChange({ visibility: next as DashboardVisibility, visibleRoleIds })
        }
      >
        {VISIBILITY_OPTIONS.map((option) => {
          const Icon = option.icon;
          return (
            <OptionCard
              key={option.id}
              value={option.id}
              icon={<Icon />}
              title={option.label}
              description={option.description}
            />
          );
        })}
      </OptionCardGroup>
      {visibility === "roles" && (
        <RolePicker
          value={visibleRoleIds}
          onChange={(roleIds) => onChange({ visibility, visibleRoleIds: roleIds })}
        />
      )}
      {visibility === "public" && publicUrl && (
        <div className="flex items-center gap-2">
          <InlineCode className="min-w-0 flex-1 truncate">{publicUrl}</InlineCode>
          <CopyButton value={publicUrl} noun="Public link" text="Copy link" />
        </div>
      )}
      <PublicAccessWarning visibility={visibility} dataSourceIds={dataSourceIds} />
      {dashboardId !== "" && (
        <TeamAccessEditor
          resourceType={dashboardsResourceTypes.dashboard}
          resourceId={dashboardId}
          compact
          subject="this dashboard"
        />
      )}
    </Panel>
  );
};
