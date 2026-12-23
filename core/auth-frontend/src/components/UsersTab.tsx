import { countLabel, doneText } from "@checkstack/common";
import React, { useState } from "react";
import {
  Card,
  CardHeader,
  CardHeaderRow,
  CardTitle,
  CardContent,
  DataTable,
  type DataTableColumn,
  Badge,
  Button,
  Checkbox,
  Popover,
  PopoverContent,
  PopoverTrigger,
  RowActions,
  RowAction,
  Alert,
  AlertDescription,
  useConfirm,
  useToast,
  Label,
  NoValue,
} from "@checkstack/ui";
import {
  BadgeCheck,
  MonitorSmartphone,
  Pencil,
  Plus,
  ShieldCheck,
  Trash,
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
import { deriveInitial } from "./identity.logic";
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

  const toggleSelected = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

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

  const selectColumn: DataTableColumn<UserRow>[] = canMarkVerified
    ? [
        {
          id: "select",
          header: "",
          cell: (user) => (
            <Checkbox
              aria-label={`Select ${user.name || user.email}`}
              checked={selectedIds.has(user.id)}
              onCheckedChange={() => toggleSelected(user.id)}
            />
          ),
        },
      ]
    : [];

  const columns: DataTableColumn<UserRow>[] = [
    ...selectColumn,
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
            <span className="text-sm font-medium">{user.name || <NoValue ariaLabel="No name" />}</span>
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              {user.email}
              <EmailVerifiedPill
                emailVerified={user.emailVerified ?? false}
                emailIsPlaceholder={isPlaceholderEmail({ email: user.email })}
              />
            </span>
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
          canMarkVerified={canMarkVerified}
          onAccess={setAccessUser}
          onSessions={setSessionsUser}
          onDelete={(id) => void handleDeleteUser(id)}
          onMarkVerified={(id) => void handleMarkVerified([id])}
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
            {canMarkVerified && selectedIds.size > 0 && (
              <Button
                size="sm"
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
              <Button onClick={() => setCreateUserDialogOpen(true)} size="sm">
                <Plus className="h-4 w-4 mr-2" />
                Add user
              </Button>
            )}
          </CardHeaderRow>
        </CardHeader>
        <CardContent>
          <Alert tone="info" className="mb-4">
            <AlertDescription>
              You cannot modify roles for your own account. This security
              measure prevents accidental self-lockout from the system and
              access elevation.
            </AlertDescription>
          </Alert>
          {canReadUsers ? (
            <DataTable
              noun={{ singular: "user", plural: "users" }}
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
              renderMobileCard={(user) => (
                <div className="group">
                  <div className="relative overflow-hidden rounded-lg border border-border bg-card p-[var(--d-pad)] transition-colors group-hover:border-border-strong">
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
                            {user.name || <NoValue ariaLabel="No name" />}
                          </span>
                          <span className="truncate text-xs text-muted-foreground">
                            {user.email}
                          </span>
                          <EmailVerifiedPill
                            emailVerified={user.emailVerified ?? false}
                            emailIsPlaceholder={isPlaceholderEmail({
                              email: user.email,
                            })}
                          />
                        </div>
                      </div>
                      <UserRowActions
                        user={user}
                        canManageUsers={canManageUsers}
                        canMarkVerified={canMarkVerified}
                        onAccess={setAccessUser}
                        onSessions={setSessionsUser}
                        onDelete={(id) => void handleDeleteUser(id)}
                        onMarkVerified={(id) => void handleMarkVerified([id])}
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

/**
 * Per-user actions, shared by the table cell and the mobile card. Both are
 * gated on `auth.users.manage` - the rule the session procedures and
 * `deleteUser` require. The built-in admin account cannot be deleted, but its
 * sessions can still be reviewed and revoked.
 */
const UserRowActions: React.FC<{
  user: UserRow;
  canManageUsers: boolean;
  canMarkVerified: boolean;
  onAccess: (user: UserRow) => void;
  onSessions: (user: UserRow) => void;
  onDelete: (userId: string) => void;
  onMarkVerified: (userId: string) => void;
}> = ({
  user,
  canManageUsers,
  canMarkVerified,
  onAccess,
  onSessions,
  onDelete,
  onMarkVerified,
}) => {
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
      {canMarkVerified &&
        !user.emailVerified &&
        !isPlaceholderEmail({ email: user.email }) && (
          <RowAction
            icon={BadgeCheck}
            label={`Mark email of ${name} verified`}
            onClick={() => onMarkVerified(user.id)}
          />
        )}
      {canManageUsers && (
        <RowAction
          icon={MonitorSmartphone}
          label={`Sessions of ${name}`}
          onClick={() => onSessions(user)}
        />
      )}
      {canManageUsers && user.email !== "admin@checkstack.com" && (
        <RowAction
          icon={Trash}
          label={`Delete ${name}`}
          tone="danger"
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
              <Pencil className="h-3.5 w-3.5" />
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
