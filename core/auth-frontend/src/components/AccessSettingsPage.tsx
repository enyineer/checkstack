import React, { useEffect } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import {
  useApi,
  accessApiRef,
  usePluginClient,
  useSettingsPage,
} from "@checkstack/frontend-api";
import { SettingsPageLayout } from "@checkstack/ui";
import {
  authAccess,
  AuthApi,
  authSettingsRedirect,
} from "@checkstack/auth-common";
import {
  authApiRef,
  AuthUser,
  Role,
  AuthStrategy,
  AccessRuleEntry,
} from "../api";
import { useAccessRules } from "../hooks/useAccessRules";
import { UsersTab } from "./UsersTab";
import { RolesTab } from "./RolesTab";
import { ApplicationsTab } from "./ApplicationsTab";
import { TeamsTab } from "./TeamsTab";

/**
 * Settings > Organization > Teams and access (`/settings/access/<section>`).
 * Teams is open to any team member or manager (or a global team reader);
 * Users, Roles and Applications are gated by their contract procedures in
 * `accessSettingsPage`. The settings shell resolves which sections the caller
 * sees and which one is active; this page renders the active one.
 */
export const AccessSettingsPage: React.FC = () => {
  const authApi = useApi(authApiRef);
  const authClient = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const view = useSettingsPage();
  const active = view?.activeSectionId ?? "teams";
  const session = authApi.useSession();
  const { isInAnyTeam } = useAccessRules();

  // Interim `?tab=` links (palette entries, bookmarks) -> the section URL.
  useEffect(() => {
    if (!searchParams.has("tab")) return;
    const target = authSettingsRedirect({ search: searchParams });
    if (target !== pathname) navigate(target, { replace: true });
  }, [searchParams, pathname, navigate]);

  const canReadUsers = accessApi.useAccess(authAccess.users.read);
  const canManageUsers = accessApi.useAccess(authAccess.users.manage);
  const canCreateUsers = accessApi.useAccess(authAccess.users.create);
  const canReadRoles = accessApi.useAccess(authAccess.roles.read);
  const canCreateRoles = accessApi.useAccess(authAccess.roles.create);
  const canUpdateRoles = accessApi.useAccess(authAccess.roles.update);
  const canDeleteRoles = accessApi.useAccess(authAccess.roles.delete);
  const canManageRoles = accessApi.useAccess(authAccess.roles.manage);
  const canManageStrategies = accessApi.useAccess(authAccess.strategies);
  const canManageApplications = accessApi.useAccess(authAccess.applications);
  const canReadTeams = accessApi.useAccess(authAccess.teams.read);
  const canManageTeams = accessApi.useAccess(authAccess.teams.manage);

  const needsUsers = active === "users";
  const needsRoles =
    active === "users" || active === "roles" || active === "applications";

  const { data: users = [], refetch: refetchUsers } =
    authClient.getUsers.useQuery(
      {},
      { enabled: canReadUsers.allowed && needsUsers },
    );
  const { data: roles = [], refetch: refetchRoles } =
    authClient.getRoles.useQuery(
      {},
      { enabled: canReadRoles.allowed && needsRoles },
    );
  const { data: accessRuleEntries = [], refetch: refetchRules } =
    authClient.getAccessRules.useQuery(
      {},
      { enabled: canReadRoles.allowed && active === "roles" },
    );
  // Users show their sign-in method; only strategy managers can read them.
  const { data: strategies = [] } = authClient.getStrategies.useQuery(
    {},
    { enabled: canManageStrategies.allowed && needsUsers },
  );

  const handleDataChange = async () => {
    await Promise.all([refetchUsers(), refetchRoles(), refetchRules()]);
  };

  const typedUsers = users as (AuthUser & { roles: string[] })[];
  const currentUserRoleIds =
    typedUsers.find((u) => u.id === session.data?.user?.id)?.roles ?? [];

  return (
    <SettingsPageLayout title="Teams and access">
      {active === "teams" && (
        <TeamsTab
          canReadTeams={isInAnyTeam || canReadTeams.allowed}
          canManageTeams={canManageTeams.allowed}
          onDataChange={async () => {}}
        />
      )}
      {active === "users" && (
        <UsersTab
          users={typedUsers}
          roles={roles as Role[]}
          strategies={strategies as AuthStrategy[]}
          currentUserId={session.data?.user?.id}
          canReadUsers={canReadUsers.allowed}
          canCreateUsers={canCreateUsers.allowed}
          canManageUsers={canManageUsers.allowed}
          canManageRoles={canManageRoles.allowed}
          onDataChange={handleDataChange}
        />
      )}
      {active === "roles" && (
        <RolesTab
          roles={roles as Role[]}
          accessRulesList={accessRuleEntries as AccessRuleEntry[]}
          userRoleIds={currentUserRoleIds}
          canReadRoles={canReadRoles.allowed}
          canCreateRoles={canCreateRoles.allowed}
          canUpdateRoles={canUpdateRoles.allowed}
          canDeleteRoles={canDeleteRoles.allowed}
          onDataChange={handleDataChange}
        />
      )}
      {active === "applications" && (
        <ApplicationsTab
          roles={roles as Role[]}
          canManageApplications={canManageApplications.allowed}
        />
      )}
    </SettingsPageLayout>
  );
};
