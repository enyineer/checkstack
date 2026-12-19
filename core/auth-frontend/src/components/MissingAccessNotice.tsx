import React from "react";
import { Lock } from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
} from "@checkstack/ui";
import {
  readyData,
  useApi,
  accessApiRef,
  usePluginClient,
} from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { ExplainAccessLink } from "./ExplainAccessLink";
import { useAccessTrail } from "../hooks/useAccessTrail";
import {
  buildInheritedLines,
  type InheritedFrom,
} from "../lib/inherited-access.logic";
import {
  collectAccessTeams,
  describeMissingAccess,
  type MissingAccessAction,
} from "../lib/missing-access.logic";

export interface MissingAccessNoticeProps {
  /** What the notice is about: "this system", "this incident". */
  subject: string;
  /** What the viewer cannot do: edit it, act on it (respond, run) or share it. */
  action: MissingAccessAction;
  /** Qualified type and id of the object, to find the teams to ask. */
  resourceType: string;
  resourceId: string;
  /** For something that follows its systems: the systems it is attached to. */
  inheritedFrom?: InheritedFrom;
  /** Whether the viewer can see the object at all. Defaults to true. */
  canView?: boolean;
  /**
   * Overrides the default "Why can't I?" link (an `ExplainAccessLink` for this
   * object and action) placed after the sentence, so every missing-access state
   * offers the same escape hatch.
   */
  explainLink?: React.ReactNode;
}

/**
 * The honest replacement for silently hiding or disabling a control: one short
 * sentence saying what the viewer can do, which role they would need and who to
 * ask ("You can view this system but not edit it (needs the Editor role): ask an
 * Owner of team Payments."). Render it ONLY when the viewer lacks the access
 * (it queries the object's grants, so it costs nothing while hidden) and only on
 * detail pages and sections, never per table row.
 */
const EXPLAIN_ACTION = {
  edit: "manage",
  operate: "operate",
  share: "share",
} as const satisfies Record<MissingAccessAction, string>;

export const MissingAccessNotice: React.FC<MissingAccessNoticeProps> = ({
  subject,
  action,
  resourceType,
  resourceId,
  inheritedFrom,
  canView = true,
  explainLink,
}) => {
  const accessApi = useApi(accessApiRef);
  const { isAuthenticated } = accessApi.useIsAuthenticated();
  const trail = useAccessTrail({
    objectType: resourceType,
    objectId: resourceId,
    inheritedFrom,
    enabled: isAuthenticated,
  });
  const authClient = usePluginClient(AuthApi);
  // Only marks which of the listed teams the viewer is in (neutral fallback).
  const myTeams = readyData(
    authClient.getMyTeams.useGatedQuery(undefined, {
      enabled: isAuthenticated,
    }),
  );
  const viewerTeamIds = React.useMemo(
    () => (myTeams?.teams ?? []).map((team) => team.id),
    [myTeams],
  );
  const lines = inheritedFrom
    ? buildInheritedLines({
        parents: trail.parents,
        parentRelations: trail.parentRelations,
        parentLabel: inheritedFrom.parentLabel,
      })
    : [];
  const text = describeMissingAccess({
    subject,
    canView,
    action,
    teams: collectAccessTeams({
      direct: trail.direct,
      inherited: lines.map((l) => ({
        teamId: l.teamId,
        teamName: l.teamName,
        role: l.role,
        parentName: l.parentName,
        parentLabel: inheritedFrom?.parentLabel,
      })),
    }),
    viewerTeamIds,
  });
  // A guest has no teams to ask and a sign-in page is the honest next step, which
  // the page's own sign-in prompt already provides.
  if (!isAuthenticated) return null;
  return (
    <Alert variant="info" data-testid="missing-access-notice">
      <AlertIcon>
        <Lock className="h-4 w-4" />
      </AlertIcon>
      <AlertContent>
        <AlertDescription>
          {text}{" "}
          {explainLink ?? (
            <ExplainAccessLink
              subject={subject}
              target={{
                objectType: resourceType,
                objectId: resourceId,
                action: EXPLAIN_ACTION[action],
              }}
            />
          )}
        </AlertDescription>
      </AlertContent>
    </Alert>
  );
};
