import { countLabel, doneText } from "@checkstack/common";
import React, { useState } from "react";
import {
  DataTable,
  type ListColumns,
  ActionIcon,
  Badge,
  Button,
  Checkbox,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useConfirm,
  useToast,
  Label,
} from "@checkstack/ui";
import {
  BadgeCheck,
  MonitorSmartphone,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  AuthApi,
  isPlaceholderEmail,
  type RoleDto,
} from "@checkstack/auth-common";
import { EmailVerifiedPill } from "./EmailVerifiedPill";
import { verifiableUserIds } from "./sign-in-methods.logic";
import type { AuthUser, AuthStrategy } from "../api";
import { CreateUserDialog } from "./CreateUserDialog";
import { UserSessionsDialog } from "./sessions/UserSessionsDialog";
import { UserAccessSheet } from "./access/UserAccessSheet";
import {
  newUserNeedsRoleUpdate,
} from "./access/new-user-roles.logic";
import { rolesForPeople, sortRolesForAssignment } from "./access/role-order.logic";

type UserRow = AuthUser & { roles: string[] };

export interface UsersTabProps {
  users: UserRow[];
  roles: RoleDto[];
  strategies: AuthStrategy[];
  currentUserId?: string;
  canReadUsers: boolean;
  /** `auth.roles.read`: the "what can this person do?" view lists capabilities. */
  canReadRoles: boolean;
  /** `auth.teams.read`: the same view lists the person's teams. */
  canReadTeams: boolean;
}

export const UsersTab: React.FC<UsersTabProps> = ({
  users,
  roles,
  strategies,
  currentUserId,
  canReadUsers,
  canReadRoles,
  canReadTeams,
}) => {
  const authClient = usePluginClient(AuthApi);
  const toast = useToast();

  const confirm = useConfirm();
  const [sessionsUser, setSessionsUser] = useState<UserRow>();
  const [accessUser, setAccessUser] = useState<UserRow>();
  const [createUserDialogOpen, setCreateUserDialogOpen] = useState(false);

  const hasCredentialStrategy = strategies.some(
    (s) => s.kind === "local-credential" && s.enabled,
  );

  // Mutations
  const deleteUserMutation = authClient.deleteUser.useGatedMutation({
    toast: { ok: doneText({ thing: "User", done: "deleted" }), fail: "Could not delete the user" },
  });

  const updateRolesMutation = authClient.updateUserRoles.useGatedMutation({
    toast: { fail: "Could not update the roles" },
    onSuccess: () => {},
  });

  const markVerifiedMutation = authClient.markEmailVerified.useGatedMutation({
    toast: {
      ok: ({ results }) => {
        const verified = results.filter((r) => r.outcome === "verified").length;
        return `${verified} email address${verified === 1 ? "" : "es"} marked as verified.`;
      },
      fail: "Could not mark the email as verified",
    },
  });
  const canMarkVerified = markVerifiedMutation.allowed;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const selectedVerifiable = verifiableUserIds({ users, selectedIds });

  const handleMarkVerified = async (userIds: string[]) => {
    const confirmed = await confirm.confirmAction({
      action: "markVerified",
      name:
        userIds.length === 1
          ? (users.find((entry) => entry.id === userIds[0])?.email ?? "this email address")
          : countLabel({ count: userIds.length, singular: "email address", plural: "email addresses" }),
      effect:
        userIds.length === 1
          ? "Only do this if you trust the address, for example because it comes from your company directory. It is recorded in the identity audit log."
          : "Only do this if you trust the addresses, for example because they come from your company directory. Each change is recorded in the identity audit log.",
    });
    if (!confirmed) return;
    markVerifiedMutation.mutate(
      { userIds },
      { onSuccess: () => setSelectedIds(new Set()) },
    );
  };

  // No fail toast: CreateUserDialog shows a failed create inline, next to the
  // form the person is still looking at.
  const createUserMutation = authClient.createCredentialUser.useGatedMutation();

  // Each control reads the verdict of the very call it makes.
  const canCreateUsers = createUserMutation.allowed;
  const canManageUsers = deleteUserMutation.allowed;
  const canManageRoles = updateRolesMutation.allowed;

  const handleDeleteUser = async (id: string) => {
    const user = users.find((entry) => entry.id === id);
    const confirmed = await confirm.confirmDelete({
      type: "user",
      name: user?.name || user?.email || "this user",
      loses: "They are signed out and can no longer sign in with this account.",
    });
    if (confirmed) deleteUserMutation.mutate({ id });
  };

  const handleToggleRole = (
    userId: string,
    roleId: string,
    currentRoles: string[],
  ) => {
    if (currentUserId === userId) {
      toast.error("You cannot update your own roles");
      return;
    }

    const newRoles = currentRoles.includes(roleId)
      ? currentRoles.filter((r) => r !== roleId)
      : [...currentRoles, roleId];

    updateRolesMutation.mutate({ userId, roles: newRoles });
  };

  const handleCreateUser = async (data: {
    name: string;
    email: string;
    password: string;
    roleIds: string[];
  }) => {
    const { roleIds, ...credentials } = data;
    const { userId } = await createUserMutation.mutateAsync(credentials);

    if (newUserNeedsRoleUpdate({ selectedRoleIds: roleIds })) {
      try {
        await updateRolesMutation.mutateAsync({ userId, roles: roleIds });
        toast.success(
          roleIds.length > 0
            ? "User created with roles assigned."
            : "User created without roles.",
        );
      } catch {
        // updateRolesMutation.onError already surfaced a toast; the user
        // record itself still exists, so flag the partial success.
        toast.warning(
          "User created, but role assignment failed. Edit the user to retry.",
        );
      }
    } else {
      toast.success("User created with the Viewer role.");
    }

  };

  const columns: ListColumns<UserRow> = {
    name: {
      id: "user",
      text: (user) => user.name || user.email,
      description: (user) => (
        <span className="flex flex-wrap items-center gap-x-2">
          {user.email}
          <EmailVerifiedPill
            emailVerified={user.emailVerified ?? false}
            emailIsPlaceholder={isPlaceholderEmail({ email: user.email })}
          />
        </span>
      ),
      searchValue: (user) => user.email,
    },
    facts: [
      {
        id: "roles",
        header: "Roles",
        priority: "high",
        card: true,
        width: "20rem",
        cell: (user) => (
          <RoleCheckboxes
            user={user}
            roles={roles}
            canManageRoles={canManageRoles}
            isSelf={currentUserId === user.id}
            onToggleRole={handleToggleRole}
          />
        ),
      },
    ],
    // Anyone who can list users may see what a person can do; sessions and
    // deletion are account actions that need `auth.users.manage`. The built-in
    // admin account cannot be deleted, but its sessions can still be reviewed
    // and revoked.
    actions: (user) => ({
      primary: {
        label: "View access",
        icon: ShieldCheck,
        onClick: () => setAccessUser(user),
      },
      more: [
        ...(canMarkVerified &&
        !user.emailVerified &&
        !isPlaceholderEmail({ email: user.email })
          ? [
              {
                label: "Mark email verified",
                icon: BadgeCheck,
                onClick: () => void handleMarkVerified([user.id]),
              },
            ]
          : []),
        ...(canManageUsers
          ? [
              {
                label: "View sessions",
                icon: MonitorSmartphone,
                onClick: () => setSessionsUser(user),
              },
            ]
          : []),
        ...(canManageUsers && user.email !== "admin@checkstack.com"
          ? [
              {
                kind: "delete" as const,
                onClick: () => void handleDeleteUser(user.id),
              },
            ]
          : []),
      ],
    }),
  };

  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">
        You cannot modify roles for your own account. This security measure
        prevents accidental self-lockout from the system and access elevation.
      </p>
      {canReadUsers ? (
        <DataTable
          noun={{ singular: "user", plural: "users" }}
          data={users}
          columns={columns}
          getRowId={(user) => user.id}
          defaultSort={{ columnId: "user", direction: "asc" }}
          selection={
            canMarkVerified
              ? { selected: selectedIds, onSelectedChange: setSelectedIds }
              : undefined
          }
          toolbar={
            <>
              {canMarkVerified && selectedIds.size > 0 && (
                <Button
                  variant="secondary"
                  disabled={selectedVerifiable.length === 0}
                  onClick={() => void handleMarkVerified(selectedVerifiable)}
                >
                  <BadgeCheck className="h-4 w-4 mr-2" />
                  Mark {selectedVerifiable.length} email
                  {selectedVerifiable.length === 1 ? "" : "s"} verified
                </Button>
              )}
              {canCreateUsers && hasCredentialStrategy && (
                <Button onClick={() => setCreateUserDialogOpen(true)}>
                  <Plus className="h-4 w-4 mr-2" />
                  New user
                </Button>
              )}
            </>
          }
          emptyState={<p className="text-muted-foreground">No users found.</p>}
        />
      ) : (
        <p className="text-muted-foreground">
          You don't have access to list users.
        </p>
      )}

      <UserAccessSheet
        user={accessUser}
        roles={roles}
        canReadRoles={canReadRoles}
        canReadTeams={canReadTeams}
        onClose={() => setAccessUser(undefined)}
      />

      <UserSessionsDialog
        user={sessionsUser}
        onClose={() => setSessionsUser(undefined)}
      />

      <CreateUserDialog
        open={createUserDialogOpen}
        onOpenChange={setCreateUserDialogOpen}
        assignableRoles={rolesForPeople({ roles })}
        onSubmit={handleCreateUser}
      />
    </>
  );
};

interface RoleCheckboxesProps {
  user: UserRow;
  roles: RoleDto[];
  canManageRoles: boolean;
  isSelf: boolean;
  onToggleRole: (
    userId: string,
    roleId: string,
    currentRoles: string[],
  ) => void;
}

/**
 * Shared per-user role assignment checkbox list, rendered both inside the
 * desktop table cell and the mobile card so the two layouts stay in sync.
 */
const RoleCheckboxes: React.FC<RoleCheckboxesProps> = ({
  user,
  roles,
  canManageRoles,
  isSelf,
  onToggleRole,
}) => {
  const assignable = sortRolesForAssignment({ roles: rolesForPeople({ roles }) });
  const assigned = assignable.filter((role) => user.roles.includes(role.id));
  const editable = canManageRoles && !isSelf;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {assigned.length === 0 && (
        <span className="text-xs text-muted-foreground">
          No roles: guest access plus team roles only.
        </span>
      )}
      {assigned.map((role) => (
        <Badge key={role.id} variant="secondary">
          {role.name}
        </Badge>
      ))}
      {editable && (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Edit roles of ${user.name || user.email}`}
            >
              <ActionIcon kind="edit" className="h-3.5 w-3.5" />
              Edit roles
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-60 space-y-2 p-3">
            {assignable.map((role) => (
              <div key={role.id} className="flex items-center space-x-2">
                <Checkbox
                  id={`role-${user.id}-${role.id}`}
                  checked={user.roles.includes(role.id)}
                  onCheckedChange={() =>
                    onToggleRole(user.id, role.id, user.roles)
                  }
                />
                <Label
                  htmlFor={`role-${user.id}-${role.id}`}
                  className="text-sm font-medium leading-none"
                >
                  {role.name}
                </Label>
              </div>
            ))}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
};
