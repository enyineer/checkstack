import { resolveRoute, type ResourceType } from "@checkstack/common";
import {
  oncallAccess,
  oncallResourceTypes,
  oncallRoutes,
} from "@checkstack/oncall-common";
import type { ChangedPolicy, ChangedRotation, RemovalResult } from "./service";

export interface RemovalNotice {
  subject: { objectType: ResourceType; id: string; name: string; url: string };
  /** The rule whose holders are told when no team owns the subject. */
  manageRule: string;
  title: string;
  body: string;
}

const quoted = (names: string[]): string =>
  names.map((name) => `"${name}"`).join(", ");

function scheduleNotice({
  rotations,
}: {
  rotations: [ChangedRotation, ...ChangedRotation[]];
}): RemovalNotice {
  const [{ scheduleId, scheduleName }] = rotations;
  const empty = rotations.filter((r) => r.empty).map((r) => r.layerName);
  const lines = [
    `A person who was deleted from Checkstack was part of the on-call schedule "${scheduleName}".`,
    "Whoever is on call now keeps the shift. The later shifts moved up, so check the coming weeks.",
  ];
  if (empty.length > 0) {
    lines.splice(
      1,
      rotations.length === empty.length ? 1 : 0,
      `Nobody is left in ${quoted(empty)}, so it covers nothing until you add people.`,
    );
  }
  return {
    subject: {
      objectType: oncallResourceTypes.schedule,
      id: scheduleId,
      name: scheduleName,
      url: resolveRoute(oncallRoutes.routes.scheduleEdit, { scheduleId }),
    },
    manageRule: oncallAccess.schedule.manage.qualifiedId,
    title:
      empty.length > 0
        ? "An on-call rotation has nobody left"
        : "An on-call rotation changed",
    body: lines.join("\n\n"),
  };
}

function policyNotice({
  policy,
  removed,
}: {
  policy: ChangedPolicy;
  removed: "person" | "team";
}): RemovalNotice {
  const { policyId, policyName, emptySteps } = policy;
  const lines = [
    `A ${removed} that was deleted from Checkstack was part of the escalation policy "${policyName}".`,
    ...(emptySteps.length > 0
      ? [
          `These steps alert nobody now and are skipped: ${emptySteps.join(", ")}. Choose who they should alert.`,
        ]
      : ["Every step still alerts somebody."]),
  ];
  return {
    subject: {
      objectType: oncallResourceTypes.policy,
      id: policyId,
      name: policyName,
      url: resolveRoute(oncallRoutes.routes.policyEdit, { policyId }),
    },
    manageRule: oncallAccess.policy.manage.qualifiedId,
    title:
      emptySteps.length > 0
        ? "An escalation step alerts nobody"
        : "An escalation policy changed",
    body: lines.join("\n\n"),
  };
}

/** Pure. One message per schedule and policy that a deleted person or team was part of. */
export function removalNotices({
  result,
  removed,
}: {
  result: RemovalResult;
  removed: "person" | "team";
}): RemovalNotice[] {
  const bySchedule = new Map<string, [ChangedRotation, ...ChangedRotation[]]>();
  for (const rotation of result.rotations) {
    const known = bySchedule.get(rotation.scheduleId);
    if (known) known.push(rotation);
    else bySchedule.set(rotation.scheduleId, [rotation]);
  }
  return [
    ...[...bySchedule.values()].map((rotations) => scheduleNotice({ rotations })),
    ...result.policies.map((policy) => policyNotice({ policy, removed })),
  ];
}

/**
 * Tell the people who manage a schedule or policy that the deletion of a person
 * or a team changed it: the members of the owning team, else everybody whose
 * role may manage it.
 */
export async function sendRemovalNotices({
  result,
  removed,
  removedId,
  ownerTeam,
  teamMembers,
  usersWithRule,
  notifyUsers,
}: {
  result: RemovalResult;
  removed: "person" | "team";
  removedId: string;
  ownerTeam(args: {
    objectType: ResourceType;
    id: string;
  }): Promise<string | undefined>;
  teamMembers(args: { teamId: string }): Promise<string[]>;
  usersWithRule(args: { accessRule: string }): Promise<string[]>;
  notifyUsers(args: {
    userIds: string[];
    title: string;
    body: string;
    importance: "warning";
    urgency: "normal";
    idempotencyKey: string;
    subjects: Array<{ kind: string; id: string; name: string; url: string }>;
    action: { label: string; url: string };
  }): Promise<unknown>;
}): Promise<void> {
  for (const { subject, manageRule, title, body } of removalNotices({
    result,
    removed,
  })) {
    const teamId = await ownerTeam(subject);
    const members = teamId ? await teamMembers({ teamId }) : [];
    const managers = (
      members.length > 0
        ? members
        : await usersWithRule({ accessRule: manageRule })
    ).filter((id) => id !== removedId);
    if (managers.length === 0) continue;
    await notifyUsers({
      userIds: managers.slice(0, 200),
      title,
      body,
      importance: "warning",
      urgency: "normal",
      idempotencyKey: `oncall.removed:${removedId}:${subject.id}`,
      subjects: [
        {
          kind: subject.objectType,
          id: subject.id,
          name: subject.name,
          url: subject.url,
        },
      ],
      action: { label: "Open", url: subject.url },
    });
  }
}
