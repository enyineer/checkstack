import React, { useState } from "react";
import {
  Card,
  CardHeader,
  CardHeaderRow,
  CardTitle,
  CardContent,
  DataTable,
  type DataTableColumn,
  Button,
  Checkbox,
  RowActions,
  RowAction,
  Alert,
  AlertDescription,
  ConfirmationModal,
  useToast,
  toastError,
} from "@checkstack/ui";
import { MonitorSmartphone, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, type RoleDto } from "@checkstack/auth-common";
import type { AuthUser, AuthStrategy } from "../api";
import { CreateUserDialog } from "./CreateUserDialog";
import { UserSessionsDialog } from "./sessions/UserSessionsDialog";
import { deriveInitial } from "./identity.logic";
import { UserAccessSheet } from "./access/UserAccessSheet";
import {
  newUserNeedsRoleUpdate,
} from "./access/new-user-roles.logic";
import { sortRolesForAssignment } from "./access/role-order.logic";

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

  const [userToDelete, setUserToDelete] = useState<string>();
  const [sessionsUser, setSessionsUser] = useState<UserRow>();
  const [accessUser, setAccessUser] = useState<UserRow>();
  const [createUserDialogOpen, setCreateUserDialogOpen] = useState(false);

  const hasCredentialStrategy = strategies.some(
    (s) => s.id === "credential" && s.enabled,
  );

  // Mutations
  const deleteUserMutation = authClient.deleteUser.useGatedMutation({
    onSuccess: () => {
      toast.success("User deleted successfully");
      setUserToDelete(undefined);
    },
    onError: (error) => {
      toastError(toast, "Failed to delete user", error);
    },
  });

  const updateRolesMutation = authClient.updateUserRoles.useGatedMutation({
    onSuccess: () => {},
    onError: (error) => {
      toastError(toast, "Failed to update roles", error);
    },
  });

  const createUserMutation = authClient.createCredentialUser.useGatedMutation({
    onError: (error) => {
      toastError(toast, "Failed to create user", error);
      throw error;
    },
  });

  // Each control reads the verdict of the very call it makes.
  const canCreateUsers = createUserMutation.allowed;
  const canManageUsers = deleteUserMutation.allowed;
  const canManageRoles = updateRolesMutation.allowed;

  const handleDeleteUser = () => {
    if (!userToDelete) return;
    deleteUserMutation.mutate({ id: userToDelete });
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
            ? "User created with roles assigned"
            : "User created without roles",
        );
      } catch {
        // updateRolesMutation.onError already surfaced a toast; the user
        // record itself still exists, so flag the partial success.
        toast.warning(
          "User created, but role assignment failed. Edit the user to retry.",
        );
      }
    } else {
      toast.success("User created with the Viewer role");
    }

  };

  const columns: DataTableColumn<UserRow>[] = [
    {
      id: "user",
      header: "User",
      sortValue: (user) => user.name || user.email,
      searchValue: (user) => `${user.name ?? ""} ${user.email}`,
      cell: (user) => (
        <div className="flex items-center gap-3">
          <span
            data-avatar
            className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-inset text-xs font-semibold text-muted-foreground"
            aria-hidden
          >
            {deriveInitial(user)}
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="text-sm font-medium">{user.name || "N/A"}</span>
            <span className="text-xs text-muted-foreground">{user.email}</span>
          </div>
        </div>
      ),
    },
    {
      id: "roles",
      header: "Roles",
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
    {
      id: "actions",
      header: "Actions",
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (user) => (
        <UserRowActions
          user={user}
          canManageUsers={canManageUsers}
          onAccess={setAccessUser}
          onSessions={setSessionsUser}
          onDelete={setUserToDelete}
        />
      ),
    },
  ];

  return (
    <>
      <Card>
        <CardHeader>
          <CardHeaderRow>
            <CardTitle>User management</CardTitle>
            {canCreateUsers && hasCredentialStrategy && (
              <Button onClick={() => setCreateUserDialogOpen(true)} size="sm">
                <Plus className="h-4 w-4 mr-2" />
                Create user
              </Button>
            )}
          </CardHeaderRow>
        </CardHeader>
        <CardContent>
          <Alert variant="info" className="mb-4">
            <AlertDescription>
              You cannot modify roles for your own account. This security
              measure prevents accidental self-lockout from the system and
              access elevation.
            </AlertDescription>
          </Alert>
          {canReadUsers ? (
            <DataTable
              data={users}
              columns={columns}
              getRowId={(user) => user.id}
              searchPlaceholder="Search users..."
              defaultSort={{ columnId: "user", direction: "asc" }}
              getRowProps={() => ({
                className: "hover:bg-surface-inset transition-colors",
              })}
              emptyState={
                <p className="text-muted-foreground">No users found.</p>
              }
              noResultsState={
                <p className="text-muted-foreground">
                  No users match your search.
                </p>
              }
              renderMobileCard={(user) => (
                <div className="group">
                  <div className="relative overflow-hidden rounded-[var(--d-card-r)] border border-border bg-card p-[var(--d-pad)] transition-colors group-hover:border-border-strong">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          data-avatar
                          className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-inset text-xs font-semibold text-muted-foreground"
                          aria-hidden
                        >
                          {deriveInitial(user)}
                        </span>
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-sm font-medium">
                            {user.name || "N/A"}
                          </span>
                          <span className="truncate text-xs text-muted-foreground">
                            {user.email}
                          </span>
                        </div>
                      </div>
                      <UserRowActions
                        user={user}
                        canManageUsers={canManageUsers}
                        onAccess={setAccessUser}
                        onSessions={setSessionsUser}
                        onDelete={setUserToDelete}
                      />
                    </div>
                    <div className="mt-3 border-t border-border/60 pt-3">
                      <p className="mb-2 text-xs font-medium text-muted-foreground">
                        Roles
                      </p>
                      <RoleCheckboxes
                        user={user}
                        roles={roles}
                        canManageRoles={canManageRoles}
                        isSelf={currentUserId === user.id}
                        onToggleRole={handleToggleRole}
                      />
                    </div>
                  </div>
                </div>
              )}
            />
          ) : (
            <p className="text-muted-foreground">
              You don't have access to list users.
            </p>
          )}
        </CardContent>
      </Card>

      <ConfirmationModal
        isOpen={!!userToDelete}
        onClose={() => setUserToDelete(undefined)}
        onConfirm={handleDeleteUser}
        title="Delete user"
        message="Are you sure you want to delete this user? This action cannot be undone."
      />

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
        assignableRoles={roles.filter((role) => role.isAssignable !== false)}
        onSubmit={handleCreateUser}
      />
    </>
  );
};

/**
 * Per-user actions, shared by the table cell and the mobile card. Both are
 * gated on `auth.users.manage` - the rule the session procedures and
 * `deleteUser` require. The built-in admin account cannot be deleted, but its
 * sessions can still be reviewed and revoked.
 */
const UserRowActions: React.FC<{
  user: UserRow;
  canManageUsers: boolean;
  onAccess: (user: UserRow) => void;
  onSessions: (user: UserRow) => void;
  onDelete: (userId: string) => void;
}> = ({ user, canManageUsers, onAccess, onSessions, onDelete }) => {
  const name = user.name || user.email;
  // Anyone who can list users may see what a person can do; sessions and
  // deletion are account actions that need `auth.users.manage`.
  return (
    <RowActions>
      <RowAction
        icon={ShieldCheck}
        label={`What can ${name} do?`}
        onClick={() => onAccess(user)}
      />
      {canManageUsers && (
        <RowAction
          icon={MonitorSmartphone}
          label={`Sessions of ${name}`}
          onClick={() => onSessions(user)}
        />
      )}
      {canManageUsers && user.email !== "admin@checkstack.com" && (
        <RowAction
          icon={Trash2}
          label={`Delete ${name}`}
          tone="destructive"
          onClick={() => onDelete(user.id)}
        />
      )}
    </RowActions>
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
}) => (
  <div className="flex flex-wrap flex-col gap-2">
    {user.roles.length === 0 && (
      <p className="text-xs text-muted-foreground">
        No roles: guest access plus team roles only.
      </p>
    )}
    {sortRolesForAssignment({
      roles: roles.filter((role) => role.isAssignable !== false),
    }).map((role) => (
        <div key={role.id} className="flex items-center space-x-2">
          <Checkbox
            id={`role-${user.id}-${role.id}`}
            checked={user.roles.includes(role.id)}
            disabled={!canManageRoles || isSelf}
            onCheckedChange={() =>
              onToggleRole(user.id, role.id, user.roles)
            }
          />
          <label
            htmlFor={`role-${user.id}-${role.id}`}
            className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
          >
            {role.name}
          </label>
        </div>
      ))}
  </div>
);
