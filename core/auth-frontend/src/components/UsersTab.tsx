import { CHANGES_SAVED, countLabel, doneText } from "@checkstack/common";
import React, { useState } from "react";
import {
  Badge,
  DataTable,
  type ListColumns,
  Button,
  useConfirm,
  usePageCreateAction,
  useToast,
} from "@checkstack/ui";
import {
  Ban,
  BadgeCheck,
  CircleCheck,
  KeyRound,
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
import { UserTokensDialog } from "./api-tokens/UserTokensDialog";
import { RolesCell } from "./RolesCell";
import { UserAccessSheet } from "./access/UserAccessSheet";
import {
  newUserNeedsRoleUpdate,
} from "./access/new-user-roles.logic";
import { rolesForPeople } from "./access/role-order.logic";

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
  const [tokensUser, setTokensUser] = useState<UserRow>();
  const [accessUser, setAccessUser] = useState<UserRow>();
  const [createUserDialogOpen, setCreateUserDialogOpen] = useState(false);

  const hasCredentialStrategy = strategies.some(
    (s) => s.kind === "local-credential" && s.enabled,
  );

  // Mutations
  const deleteUserMutation = authClient.deleteUser.useGatedMutation({
    toast: { ok: doneText({ thing: "User", done: "deleted" }), fail: "Could not delete the user" },
  });

  const setDisabledMutation = authClient.setUserDisabled.useGatedMutation({
    toast: {
      ok: ({ disabled }) =>
        doneText({ thing: "User", done: disabled ? "disabled" : "enabled" }),
      fail: "Could not change the account",
    },
  });

  const updateRolesMutation = authClient.updateUserRoles.useGatedMutation({
    // A failure shows in the dialog that is still open.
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

  const handleDisableUser = async (user: UserRow) => {
    const confirmed = await confirm.confirmAction({
      action: "disable",
      type: "user",
      name: user.name || user.email,
      effect:
        "They are signed out at once and cannot sign in. Their API tokens and connected apps stop working until you enable them again.",
    });
    if (confirmed) setDisabledMutation.mutate({ userId: user.id, disabled: true });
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
            ? "User created with the roles you chose."
            : "User created without roles.",
        );
      } catch {
        // The account exists either way; say what is left to do.
        toast.warning(
          "User created, but the roles were not saved. Use Edit roles to try again.",
        );
      }
    } else {
      toast.success("User created with the Viewer role.");
    }

  };

  usePageCreateAction(
    canCreateUsers && hasCredentialStrategy && (
      <Button onClick={() => setCreateUserDialogOpen(true)}>
        <Plus className="h-4 w-4" />
        New user
      </Button>
    ),
  );

  const columns: ListColumns<UserRow> = {
    name: {
      id: "user",
      text: (user) => user.name || user.email,
      description: (user) => (
        <span className="flex flex-wrap items-center gap-x-2">
          {user.email}
          {user.disabled && <Badge variant="secondary">Disabled</Badge>}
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
          <RolesCell
            name={user.name || user.email}
            roleIds={user.roles}
            roles={rolesForPeople({ roles })}
            emptyText="No roles. Only what their teams allow."
            editable={canManageRoles && currentUserId !== user.id}
            onSave={async (roleIds) => {
              await updateRolesMutation.mutateAsync({ userId: user.id, roles: roleIds });
              toast.success(CHANGES_SAVED);
            }}
          />
        ),
      },
    ],
    // Anyone who can list users may see what a person can do; sessions and
    // deletion are account actions that need `auth.users.manage`. Nobody deletes
    // themselves; the server also refuses to delete the last administrator.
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
              {
                label: "View API tokens",
                icon: KeyRound,
                onClick: () => setTokensUser(user),
              },
            ]
          : []),
        ...(setDisabledMutation.allowed && user.id !== currentUserId
          ? [
              user.disabled
                ? {
                    label: "Enable user",
                    icon: CircleCheck,
                    onClick: () =>
                      setDisabledMutation.mutate({ userId: user.id, disabled: false }),
                  }
                : {
                    label: "Disable user",
                    icon: Ban,
                    onClick: () => void handleDisableUser(user),
                  },
            ]
          : []),
        ...(canManageUsers && user.id !== currentUserId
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
        You cannot change your own roles. Ask another administrator.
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
              canMarkVerified && selectedIds.size > 0 ? (
                <Button
                  variant="secondary"
                  disabled={selectedVerifiable.length === 0}
                  onClick={() => void handleMarkVerified(selectedVerifiable)}
                >
                  <BadgeCheck className="h-4 w-4 mr-2" />
                  Mark {selectedVerifiable.length} email
                  {selectedVerifiable.length === 1 ? "" : "s"} verified
                </Button>
              ) : undefined
          }
          emptyState={<p className="text-muted-foreground">No users yet.</p>}
        />
      ) : (
        <p className="text-muted-foreground">
          Your role does not let you see the users.
        </p>
      )}

      <UserAccessSheet
        user={accessUser}
        roles={roles}
        canReadRoles={canReadRoles}
        canReadTeams={canReadTeams}
        onClose={() => setAccessUser(undefined)}
      />

      <UserTokensDialog user={tokensUser} onClose={() => setTokensUser(undefined)} />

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

