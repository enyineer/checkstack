import { Checkbox, Label } from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { NotificationApi, type FollowSubject } from "@checkstack/notification-common";
import { followEverythingSetting } from "./followMenu.logic";
import { teamFollowRowState } from "./teamFollow.logic";

/**
 * "Follow for a team" in the Follow menu: one checkbox per team the caller
 * manages. Mounted only while the menu is open, so list rows pay nothing for
 * it. A team that may not read the resource is refused by the backend (the
 * toast says so); a team only ever receives what it can read.
 */
export function TeamFollowSection({ subject, label }: { subject: FollowSubject; label: string }) {
  const auth = usePluginClient(AuthApi);
  // An optional section: without a readable team list it is simply absent.
  const data = readyData(auth.getMyTeams.useGatedQuery(undefined, { staleTime: 60_000 }));
  const teams = data?.managedTeams ?? [];
  if (teams.length === 0) return null;
  return (
    <div className="border-t border-border px-4 py-3">
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">Follow for a team</p>
      <ul className="-mx-2">
        {teams.map((team) => (
          <TeamFollowRow
            key={team.id}
            teamId={team.id}
            teamName={team.name}
            subject={subject}
            label={label}
          />
        ))}
      </ul>
    </div>
  );
}

function TeamFollowRow({
  teamId,
  teamName,
  subject,
  label,
}: {
  teamId: string;
  teamName: string;
  subject: FollowSubject;
  label: string;
}) {
  const client = usePluginClient(NotificationApi);
  const read = client.getTeamFollowStates.useGatedQuery(
    { teamId, items: [subject] },
    { staleTime: 30_000 },
  );
  const data = readyData(read);
  const setFollow = client.setTeamFollow.useMutation({
    toast: { fail: `Could not change what ${teamName} follows` },
  });
  const unfollow = client.unfollowTeam.useMutation({
    toast: { fail: `Could not change what ${teamName} follows` },
  });
  const row = teamFollowRowState(data?.[0]);
  // Not ready (loading, failed, denied): the box is disabled, never shown as
  // a confident "not followed".
  const pending = read.state !== "ready" || setFollow.isPending || unfollow.isPending;

  const change = (on: boolean) => {
    const ref = { teamId, targetTypeId: subject.targetTypeId, resourceKey: subject.resourceKey };
    if (on) setFollow.mutate({ ...ref, setting: followEverythingSetting(), label });
    else unfollow.mutate(ref);
  };

  return (
    <li className="rounded px-2 hover:bg-hover">
      <Label className="font-normal leading-normal flex min-h-8 items-center gap-2 text-sm" title={row.hint}>
        <Checkbox
          checked={row.checked}
          disabled={pending || row.locked}
          onCheckedChange={(checked: boolean) => change(checked)}
        />
        <span className="min-w-0 flex-1 truncate">{teamName}</span>
        {row.hint && (
          <span className="max-w-32 shrink-0 truncate text-xs text-muted-foreground">
            {row.hint}
          </span>
        )}
      </Label>
    </li>
  );
}
