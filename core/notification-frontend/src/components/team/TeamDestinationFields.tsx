import { useState } from "react";
import {
  DynamicForm,
  Input,
  SearchInput,
  Label,
  MarkdownBlock,
  ListboxOption,
  Panel,
  type DynamicFormProps,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { NotificationApi, type TeamChannelStrategy } from "@checkstack/notification-common";
import {
  pickedAddress,
  TEAM_CHANNEL_FIELD_PREFIX,
  TEAM_CHANNEL_NAME_ANCHOR,
} from "./teamChannelSetup.logic";

/**
 * The Destination section's content: where the strategy says to find the
 * address, the channel's name, a destination picker when the strategy can list
 * destinations itself, and the strategy's address form. A picked destination
 * replaces the address: what was typed before (a webhook URL) named another
 * destination. Secret address fields arrive blank when editing: blank keeps them.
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
  fieldErrors,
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
  /** What the server said about single address fields when it refused a save. */
  fieldErrors: DynamicFormProps["fieldErrors"];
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
          <SearchInput
            id="tc-destination-search"
            what="destinations"
            value={query}
            onValueChange={setQuery}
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
                  onAddressChange(pickedAddress({ picked: option.address, keptSecrets }));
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
        fieldErrors={fieldErrors}
        idPrefix={TEAM_CHANNEL_FIELD_PREFIX}
      />
      {mode === "edit" && (
        <p className="text-xs text-muted-foreground">
          {keptSecrets.length > 0 &&
            "Saved secrets are not shown: leave a field blank to keep its value. "}
          A changed address stops delivery until you confirm the code sent there.
        </p>
      )}
    </div>
  );
}
