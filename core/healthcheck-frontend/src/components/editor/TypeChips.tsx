import React from "react";
import { pluginIconSchema, type PluginIcon } from "@checkstack/common";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DynamicIcon,
  Input,
  OptionCard,
  OptionCardGroup,
  Subheading,
} from "@checkstack/ui";
import { Activity, LayoutGrid, Search } from "lucide-react";
import { featuredChoices, groupedChoices, type TypeChoice } from "./type-choices.logic";

function ChoiceIcon({ icon }: { icon: PluginIcon | undefined }): React.ReactElement {
  const parsed = pluginIconSchema.safeParse(icon);
  return (
    <DynamicIcon
      name={parsed.success ? parsed.data : undefined}
      fallback={Activity}
      className="h-4 w-4 shrink-0 text-muted-foreground"
    />
  );
}

export interface TypeChipsProps {
  choices: ReadonlyArray<TypeChoice>;
  /** The key of the picked choice. */
  selectedKey: string | undefined;
  onPick: (choice: TypeChoice) => void;
  disabled?: boolean;
}

/**
 * "What to check": the featured check types as chips, plus "More types"
 * with the searchable catalog grouped by category. All of it comes from the
 * installed strategies' `templates`.
 */
export function TypeChips({ choices, selectedKey, onPick, disabled }: TypeChipsProps): React.ReactElement {
  const [moreOpen, setMoreOpen] = React.useState(false);
  const featured = featuredChoices(choices);
  // A picked type that is not featured still shows as a chip.
  const picked = choices.find((choice) => choice.key === selectedKey);
  const chips = picked && !featured.some((choice) => choice.key === picked.key) ? [...featured, picked] : featured;
  return (
    <div className="space-y-2">
      <OptionCardGroup
        ariaLabel="Check type"
        columns={3}
        value={selectedKey}
        onValueChange={(key) => {
          const choice = chips.find((entry) => entry.key === key);
          if (choice) onPick(choice);
        }}
      >
        {chips.map((choice) => (
          <OptionCard
            key={choice.key}
            value={choice.key}
            title={choice.label}
            icon={<ChoiceIcon icon={choice.icon} />}
            disabled={disabled}
          />
        ))}
      </OptionCardGroup>
      {/* What the picked type checks, in a line (hovering a chip shows the same). */}
      {picked?.description && <p className="text-sm text-muted-foreground">{picked.description}</p>}
      {/* Quiet, outside the radio group: the featured types come first. */}
      <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setMoreOpen(true)} disabled={disabled}>
        <LayoutGrid className="mr-1.5 h-4 w-4" aria-hidden />
        More types
      </Button>
      <MoreTypesDialog
        open={moreOpen}
        onOpenChange={setMoreOpen}
        choices={choices}
        selectedKey={selectedKey}
        onPick={(choice) => {
          setMoreOpen(false);
          onPick(choice);
        }}
      />
    </div>
  );
}

function MoreTypesDialog({
  open,
  onOpenChange,
  choices,
  selectedKey,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  choices: ReadonlyArray<TypeChoice>;
  selectedKey: string | undefined;
  onPick: (choice: TypeChoice) => void;
}): React.ReactElement {
  const [query, setQuery] = React.useState("");
  const groups = groupedChoices({ choices, query });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Choose what to check</DialogTitle>
          <DialogDescription>Every check type installed on this instance.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            aria-label="Search check types"
            placeholder="Search check types"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="pl-9"
            autoFocus
          />
        </div>
        <div className="max-h-[60dvh] space-y-5 overflow-y-auto pr-1">
          {groups.length === 0 && (
            <p className="py-8 text-center text-sm text-muted-foreground">No check type matches your search.</p>
          )}
          {groups.map((group) => (
            <section key={group.category} className="space-y-2">
              <Subheading tone="label">{group.label}</Subheading>
              <OptionCardGroup
                ariaLabel={group.label}
                columns={2}
                value={selectedKey}
                onValueChange={(key) => {
                  const choice = group.choices.find((entry) => entry.key === key);
                  if (choice) onPick(choice);
                }}
              >
                {group.choices.map((choice) => (
                  <OptionCard
                    key={choice.key}
                    value={choice.key}
                    title={choice.label}
                    icon={<ChoiceIcon icon={choice.icon} />}
                    description={
                      choice.description ? <span className="line-clamp-2">{choice.description}</span> : undefined
                    }
                  />
                ))}
              </OptionCardGroup>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
