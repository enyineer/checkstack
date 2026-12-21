import React from "react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { useAccessTrail } from "../hooks/useAccessTrail";
import { collectAccessTeams, whoToAsk } from "../lib/missing-access.logic";

export interface AccessRequestHintProps {
  /** Qualified type and id of the object the viewer may not open. */
  resourceType: string;
  resourceId: string;
}

/**
 * The line under an "Access denied" page about one object: who can give the
 * viewer access ("Ask an Owner of team Payments." / "Ask an administrator.").
 * It names the owning team's Owners where the grants are readable and falls
 * back to "an administrator" where they are not, so it never guesses. Mount it
 * only on a denied detail page (it queries the object's grants).
 */
export const AccessRequestHint: React.FC<AccessRequestHintProps> = ({
  resourceType,
  resourceId,
}) => {
  const accessApi = useApi(accessApiRef);
  const { isAuthenticated } = accessApi.useIsAuthenticated();
  const trail = useAccessTrail({
    objectType: resourceType,
    objectId: resourceId,
    enabled: isAuthenticated,
  });
  const authClient = usePluginClient(AuthApi);
  const myTeams = readyData(
    authClient.getMyTeams.useGatedQuery(undefined, { enabled: isAuthenticated }),
  );
  const viewerTeamIds = React.useMemo(
    () => (myTeams?.teams ?? []).map((team) => team.id),
    [myTeams],
  );
  // A guest signs in first; there is no one to ask yet.
  if (!isAuthenticated) return null;
  const who = whoToAsk({
    action: "edit",
    teams: collectAccessTeams({ direct: trail.direct, inherited: [] }),
    viewerTeamIds,
  });
  return <>Ask {who} for access.</>;
};
