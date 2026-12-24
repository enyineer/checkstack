import { doneText } from "@checkstack/common";
import React, { useState } from "react";
import {
  Badge,
  Button,
  CancelButton,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  useConfirm,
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
  teamName: string;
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
  teamName,
  members,
  managers,
  canManageThisTeam,
}) => {
  const authClient = usePluginClient(AuthApi);
  const confirm = useConfirm();
  const [picked, setPicked] = useState<Person>();

  const addMember = authClient.addUserToTeam.useMutation({
    toast: { ok: doneText({ thing: "Member", done: "added" }), fail: "Could not add the member" },
    onSuccess: () => setPicked(undefined),
  });
  const removeMember = authClient.removeUserFromTeam.useMutation({
    toast: { ok: doneText({ thing: "Member", done: "removed" }), fail: "Could not remove the member" },
  });
  const addManager = authClient.addTeamManager.useMutation({
    toast: { ok: "They now manage the team.", fail: "Could not make them a manager" },
  });
  const removeManager = authClient.removeTeamManager.useMutation({
    toast: { ok: doneText({ thing: "Manager role", done: "removed" }), fail: "Could not remove the manager role" },
  });

  const toggleManager = async ({
    member,
    isManager,
  }: {
    member: Person;
    isManager: boolean;
  }) => {
    const confirmed = isManager
      ? await confirm.confirmAction({
          action: "remove",
          type: "manager",
          name: `${member.name} as manager`,
          effect: `They stay in ${teamName}, but can no longer add and remove people or rename it.`,
        })
      : await confirm.confirmAction({
          action: "makeTeamManager",
          name: member.name,
          effect: `They can then add and remove people in ${teamName} and rename it.`,
        });
    if (!confirmed) return;
    const change = { teamId, userId: member.id };
    if (isManager) removeManager.mutate(change);
    else addManager.mutate(change);
  };

  const removePerson = async (member: Person) => {
    const confirmed = await confirm.confirmAction({
      action: "remove",
      type: "member",
      name: `${member.name} from ${teamName}`,
      effect: "They lose the access this team gives them.",
    });
    if (confirmed) removeMember.mutate({ teamId, userId: member.id });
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
            materialize on first login), so both facts are spelled out. */}
        {canManageThisTeam && (
          <div className="space-y-1">
            <UserPickerCombobox
              onSelect={setPicked}
              excludeUserIds={members.map((m) => m.id)}
              disabled={addMember.isPending}
            />
            <p className="text-xs text-muted-foreground">
              Finds everyone who has signed in at least once and is not a member
              yet.
            </p>
            {picked && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-inset p-2 text-sm">
                <span className="min-w-0 truncate">
                  <span className="font-medium">{picked.name}</span>{" "}
                  <span className="text-muted-foreground">{picked.email}</span>
                </span>
                <span className="flex gap-2">
                  <CancelButton
                    size="sm"
                    disabled={addMember.isPending}
                    onClick={() => setPicked(undefined)}
                  />
                  <Button
                    size="sm"
                    disabled={addMember.isPending}
                    onClick={() => addMember.mutate({ teamId, userId: picked.id })}
                  >
                    {addMember.isPending ? "Adding..." : "Add member"}
                  </Button>
                </span>
              </div>
            )}
          </div>
        )}

        <div className="divide-y rounded-lg border border-border bg-card">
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
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-3"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{member.name}</div>
                    <div className="truncate text-sm text-muted-foreground">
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
                            void toggleManager({ member, isManager })
                          }
                          title={
                            isManager
                              ? "Remove manager role"
                              : "Make manager"
                          }
                          aria-label={
                            isManager
                              ? `Remove manager role from ${member.name}`
                              : `Make ${member.name} a manager`
                          }
                        >
                          <Crown
                            className={`mr-1.5 h-4 w-4 ${
                              isManager ? "text-warning" : ""
                            }`}
                          />
                          {isManager ? "Remove manager" : "Make manager"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void removePerson(member)}
                          title="Remove from team"
                          aria-label={`Remove ${member.name} from team`}
                        >
                          <UserMinus className="mr-1.5 h-4 w-4" />
                          Remove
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
