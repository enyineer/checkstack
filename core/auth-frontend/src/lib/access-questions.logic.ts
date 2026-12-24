import { countLabel } from "@checkstack/common";
import { teamRoleLabel } from "./team-roles.logic";

/** What a team with a role can do with one thing, after "Its members can then". */
const ABILITY: Record<string, (thing: string) => string> = {
  viewer: (thing) => `see ${thing}, but not change it`,
  responder: (thing) => `act on ${thing}, but not change it`,
  editor: (thing) => `change ${thing}, but not share it with other teams`,
  owner: (thing) => `change ${thing} and share it with other teams`,
};

/** "Its 5 members", or "Its members" when the count is not known. */
function membersOf({ memberCount }: { memberCount: number | undefined }): string {
  return memberCount === undefined
    ? "Its members"
    : `Its ${countLabel({ count: memberCount, singular: "member" })}`;
}

const CANNOT_UNDO =
  "This is your own team: you cannot undo it yourself, an administrator has to.";

/** What a changed role means: who can do what with which thing afterwards. */
export function roleChangeEffect({
  thing,
  role,
  memberCount,
  locksMeOut,
}: {
  /** "checkout-api", "this system". */
  thing: string;
  role: string;
  memberCount: number | undefined;
  /** The caller loses rights they cannot give back to themselves. */
  locksMeOut: boolean;
}): string {
  const ability = ABILITY[role]?.(thing) ?? `use ${thing} as ${teamRoleLabel({ role })}`;
  return `${membersOf({ memberCount })} can then ${ability}.${locksMeOut ? ` ${CANNOT_UNDO}` : ""}`;
}

/** What taking a thing away from a team means. */
export function removeAccessEffect({
  thing = "it",
  attached = false,
  memberCount,
  own,
}: {
  thing?: string;
  /** Other things hang on it and follow (a system). */
  attached?: boolean;
  memberCount: number | undefined;
  /** The caller is in this team and is not an administrator. */
  own: boolean;
}): string {
  const what = attached ? `${thing} or what is attached to it` : thing;
  return `${membersOf({ memberCount })} can no longer change ${what}.${own ? " You will lose access too." : ""}`;
}
