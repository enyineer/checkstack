import React from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  toastError,
  useToast,
} from "@checkstack/ui";
import { Crown, UserMinus, Users } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { UserPickerCombobox } from "./UserPickerCombobox";

interface Person {
  id: string;
  name: string;
  email: string;
}

export interface TeamMembersSectionProps {
  teamId: string;
  members: readonly Person[];
  managers: readonly Person[];
  /** A global teams admin or a manager of THIS team may change membership. */
  canManageThisTeam: boolean;
}

/**
 * Members and managers of one team. Managers run the team (add and remove
 * people, rename it); they get no extra access to systems, which is decided by
 * the team's role on each system.
 */
export const TeamMembersSection: React.FC<TeamMembersSectionProps> = ({
  teamId,
  members,
  managers,
  canManageThisTeam,
}) => {
  const authClient = usePluginClient(AuthApi);
  const toast = useToast();

  const addMember = authClient.addUserToTeam.useMutation({
    onSuccess: () => toast.success("Member added successfully"),
    onError: (error) => toastError(toast, "Failed to add member", error),
  });
  const removeMember = authClient.removeUserFromTeam.useMutation({
    onSuccess: () => toast.success("Member removed"),
    onError: (error) => toastError(toast, "Failed to remove member", error),
  });
  const addManager = authClient.addTeamManager.useMutation({
    onSuccess: () => toast.success("Member promoted to manager"),
    onError: (error) => toastError(toast, "Failed to promote to manager", error),
  });
  const removeManager = authClient.removeTeamManager.useMutation({
    onSuccess: () => toast.success("Manager role removed"),
    onError: (error) =>
      toastError(toast, "Failed to remove manager role", error),
  });

  const toggleManager = ({
    userId,
    isManager,
  }: {
    userId: string;
    isManager: boolean;
  }) => {
    if (isManager) removeManager.mutate({ teamId, userId });
    else addManager.mutate({ teamId, userId });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="h-4 w-4" aria-hidden />
          Members and managers
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* The field searches the whole user directory to ADD someone, it is not
            a filter over the member list below, and a user only exists in that
            directory once they have signed in at least once (SSO/LDAP accounts
            materialise on first login), so both facts are spelled out. */}
        {canManageThisTeam && (
          <div className="space-y-1">
            <UserPickerCombobox
              onSelect={(user) =>
                addMember.mutate({ teamId, userId: user.id })
              }
              excludeUserIds={members.map((m) => m.id)}
              disabled={addMember.isPending}
            />
            <p className="text-xs text-muted-foreground">
              Adds a new member to this team. Only users who have signed in at
              least once can be found; current members are hidden.
            </p>
          </div>
        )}

        <div className="max-h-72 divide-y overflow-y-auto rounded-lg border border-border bg-card">
          {members.length === 0 ? (
            <p className="py-4 text-center text-muted-foreground">
              No members yet
            </p>
          ) : (
            members.map((member) => {
              const isManager = managers.some((m) => m.id === member.id);
              return (
                <div
                  key={member.id}
                  className="flex items-center justify-between p-3"
                >
                  <div>
                    <div className="font-medium">{member.name}</div>
                    <div className="text-sm text-muted-foreground">
                      {member.email}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {isManager && (
                      <Badge variant="secondary">
                        <Crown className="mr-1 h-3 w-3" />
                        Manager
                      </Badge>
                    )}
                    {canManageThisTeam && (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            toggleManager({ userId: member.id, isManager })
                          }
                          title={
                            isManager
                              ? "Remove manager role"
                              : "Promote to manager"
                          }
                          aria-label={
                            isManager
                              ? `Remove manager role from ${member.name}`
                              : `Promote ${member.name} to manager`
                          }
                        >
                          <Crown
                            className={`h-4 w-4 ${
                              isManager ? "text-warning" : ""
                            }`}
                          />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            removeMember.mutate({ teamId, userId: member.id })
                          }
                          title="Remove from team"
                          aria-label={`Remove ${member.name} from team`}
                        >
                          <UserMinus className="h-4 w-4" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </CardContent>
    </Card>
  );
};
