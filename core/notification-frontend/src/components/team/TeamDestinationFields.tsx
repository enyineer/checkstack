import { useState } from "react";
import {
  DynamicForm,
  Input,
  Label,
  MarkdownBlock,
  ListboxOption,
  Panel,
  type DynamicFormProps,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { NotificationApi, type TeamChannelStrategy } from "@checkstack/notification-common";
import { mergePickedAddress } from "./teamChannels.logic";
import { TEAM_CHANNEL_FIELD_PREFIX, TEAM_CHANNEL_NAME_ANCHOR } from "./teamChannelSetup.logic";

/**
 * The Destination section's content: where the strategy says to find the
 * address, the channel's name, a destination picker when the strategy can list
 * destinations itself, and the strategy's address form. A picked destination
 * fills only the fields the list knows and keeps what was typed (the webhook
 * URL). Secret address fields arrive blank when editing: blank keeps them.
 */
export function TeamDestinationFields({
  teamId,
  strategy,
  mode,
  name,
  onNameChange,
  address,
  onAddressChange,
  onAddressDefaultsFilled,
  keptSecrets,
}: {
  teamId: string;
  strategy: TeamChannelStrategy;
  mode: "create" | "edit";
  name: string;
  onNameChange: (name: string) => void;
  address: Record<string, unknown>;
  onAddressChange: (address: Record<string, unknown>) => void;
  /** Defaults the address form fills in: for the draft and the saved address. */
  onAddressDefaultsFilled: DynamicFormProps["onDefaultsFilled"];
  keptSecrets: readonly string[];
}) {
  const client = usePluginClient(NotificationApi);
  const [query, setQuery] = useState("");
  // Picker options: an unreadable search leaves the address to type in.
  const searchOptions = readyData(
    client.searchTeamDestinations.useGatedQuery(
      { teamId, strategyQualifiedId: strategy.qualifiedId, query },
      { enabled: strategy.supportsSearch },
    ),
  );

  return (
    <div className="space-y-5">
      {strategy.instructions && (
        <Panel>
          <MarkdownBlock size="sm">{strategy.instructions}</MarkdownBlock>
        </Panel>
      )}

      <div className="max-w-md space-y-2">
        <Label htmlFor={TEAM_CHANNEL_NAME_ANCHOR}>Name</Label>
        <Input
          id={TEAM_CHANNEL_NAME_ANCHOR}
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          placeholder="#payments-alerts"
          maxLength={100}
        />
        <p className="text-xs text-muted-foreground">
          Shown in the team&apos;s channel list. Name where it goes, so two channels are easy to tell
          apart.
        </p>
      </div>

      {strategy.supportsSearch && (
        <div className="max-w-md space-y-2">
          <Label htmlFor="tc-destination-search">Find a destination</Label>
          <Input
            id="tc-destination-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search destinations"
            aria-label="Search destinations"
          />
          <div
            role="listbox"
            aria-label="Matching destinations"
            className="max-h-40 overflow-y-auto rounded-md border border-border bg-card"
          >
            {(searchOptions ?? []).map((option) => (
              <ListboxOption
                key={option.label}
                description={option.description}
                className="rounded-none px-3"
                onSelect={() => {
                  onAddressChange(mergePickedAddress({ current: address, picked: option.address }));
                  if (mode === "create" && name.trim() === "") onNameChange(option.label);
                }}
              >
                {option.label}
              </ListboxOption>
            ))}
          </div>
        </div>
      )}

      <DynamicForm
        key={strategy.qualifiedId}
        schema={strategy.addressSchema}
        value={address}
        onValueChange={onAddressChange}
        onDefaultsFilled={onAddressDefaultsFilled}
        keepExistingSecretFields={[...keptSecrets]}
        idPrefix={TEAM_CHANNEL_FIELD_PREFIX}
      />
      {mode === "edit" && (
        <p className="text-xs text-muted-foreground">
          Secret fields (webhook URLs, tokens) are not shown: leave them blank to keep them. A changed
          address stops delivery until you confirm the code sent there.
        </p>
      )}
    </div>
  );
}
