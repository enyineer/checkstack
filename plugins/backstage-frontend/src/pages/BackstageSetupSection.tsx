import React, { useState } from "react";
import { accessApiRef, useApi, usePluginClient } from "@checkstack/frontend-api";
import { BackstageApi } from "@checkstack/backstage-common";
import {
  FormRow,
  QueryBoundary,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsSection,
} from "@checkstack/ui";

import { IdentityMatching } from "../components/IdentityMatching";
import { ImportPreview } from "../components/ImportPreview";
import { NoBackstageProvider } from "../components/NoBackstageProvider";
import { TeamSync } from "../components/TeamSync";

interface ProviderOption {
  id: string;
  /** A name admins read, e.g. "Backstage (production)". */
  name: string;
  /** The catalog URL, shown as secondary text. */
  target: string;
}

/**
 * The Setup tab of Settings > Organization > Backstage: the import preview, the
 * team sync and the identity matching of ONE provider, chosen once at the top.
 * Every part is remounted for another provider (`key`), so nothing on the
 * screen can belong to a provider that is not the chosen one.
 */
export function BackstageSetupSection(): React.ReactElement {
  const client = usePluginClient(BackstageApi);
  const providers = client.listImportProviders.useGatedQuery({});
  return (
    <QueryBoundary query={providers} resource="the Backstage providers" kind="form">
      {(list) =>
        list.length === 0 ? (
          <NoBackstageProvider
            title="Backstage is not connected"
            description="Add a Backstage provider to import its components as systems, sync its groups to teams and match its people to accounts."
          />
        ) : (
          <SetupForProvider client={client} providers={list} />
        )
      }
    </QueryBoundary>
  );
}

function SetupForProvider({
  client,
  providers,
}: {
  client: ReturnType<typeof usePluginClient<typeof BackstageApi>>;
  providers: readonly ProviderOption[];
}): React.ReactElement {
  // With one provider there is nothing to choose. It stays the chosen one when
  // somebody adds a second, so an open preview does not go away.
  const [chosenId, setChosenId] = useState<string | null>(() =>
    providers.length === 1 ? providers[0]!.id : null,
  );
  const providerId =
    providers.find(({ id }) => id === chosenId)?.id ??
    (providers.length === 1 ? providers[0]!.id : null);
  // The tab opens for anyone who may do ONE of the three; each card is for who
  // may do that one.
  const accessApi = useApi(accessApiRef);
  const teamSync = accessApi.useProcedureAccess(BackstageApi.contract.applyTeamSync);
  const identity = accessApi.useProcedureAccess(BackstageApi.contract.confirmIdentityMapping);

  return (
    <div className="space-y-4">
      <SettingsSection id="provider" title="Provider">
        <FormRow
          label="Backstage provider"
          htmlFor="bs-provider"
          hint={providerId === null ? "Choose the Backstage you want to work with." : undefined}
        >
          <Select value={providerId} onValueChange={setChosenId}>
            <SelectTrigger id="bs-provider" className="w-full max-w-96">
              <SelectValue placeholder="Choose a Backstage provider" />
            </SelectTrigger>
            <SelectContent>
              {providers.map((provider) => (
                <SelectItem key={provider.id} value={provider.id} description={provider.target}>
                  {provider.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormRow>
      </SettingsSection>
      {providerId !== null && (
        <React.Fragment key={providerId}>
          <SettingsSection
            id="import-preview"
            title="Import preview"
            description="Which systems the next sync creates or changes, and which are no longer in Backstage. The preview itself changes nothing."
          >
            <ImportPreview client={client} providerId={providerId} />
          </SettingsSection>
          {teamSync.allowed && (
            <SettingsSection
              id="team-sync"
              title="Team sync"
              description="Make a Checkstack team for every Backstage group that owns a component, and keep its members the same. Members you added by hand stay."
            >
              <TeamSync client={client} providerId={providerId} />
            </SettingsSection>
          )}
          {identity.allowed && (
            <SettingsSection
              id="identity-matching"
              title="Identity matching"
              description="Link Backstage users to Checkstack accounts. If two people match, neither is linked."
            >
              <IdentityMatching client={client} providerId={providerId} />
            </SettingsSection>
          )}
        </React.Fragment>
      )}
    </div>
  );
}
