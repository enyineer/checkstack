import React, { useCallback, useMemo } from "react";
import { accessApiRef, readyData, useApi, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, authAccess } from "@checkstack/auth-common";
import {
  Input,
  QueryErrorState,
  ResourcePicker,
  useLocalResourceSource,
  type PickableResource,
} from "@checkstack/ui";

import { missingTeamName } from "./group-teams.logic";

const NO_TEAMS: readonly PickableResource[] = [];

export interface TeamPickerProps {
  id?: string;
  /** The stored team id, `null` before a choice. */
  value: string | null;
  onValueChange: (teamId: string | null) => void;
  disabled?: boolean;
  invalid?: boolean;
  ariaLabel?: string;
  ariaDescribedBy?: string;
}

/** Pick one Checkstack team by its name; the id is what is stored. */
export function TeamPicker(props: TeamPickerProps): React.ReactElement {
  const client = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);
  const { allowed: seesAllTeams } = accessApi.useAccess(authAccess.teams.read);
  const teamsRead = client.getTeams.useGatedQuery({});
  const teams = readyData(teamsRead);
  const items = useMemo(
    () => teams?.map((team) => ({ id: team.id, name: team.name })) ?? NO_TEAMS,
    [teams],
  );
  const { search } = useLocalResourceSource({ items });
  const resolveSelected = useCallback(
    async (ids: string[]) =>
      ids.map((id) => ({
        id,
        name:
          items.find((team) => team.id === id)?.name ??
          missingTeamName({ stored: id, seesAllTeams }),
        accessible: true,
      })),
    [items, seesAllTeams],
  );

  if (teamsRead.state === "error") {
    return (
      <QueryErrorState
        error={teamsRead.error}
        resource="the teams"
        onRetry={() => void teamsRead.refetch()}
      />
    );
  }
  if (teams === undefined) {
    return (
      <Input
        id={props.id}
        disabled
        aria-label={props.ariaLabel}
        placeholder={teamsRead.state === "denied" ? "You may not see teams" : "Loading teams..."}
      />
    );
  }
  return <ResourcePicker {...props} noun="team" search={search} resolveSelected={resolveSelected} />;
}
