import React from "react";
import { Search, UserPlus } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import {
  Input,
  Popover,
  PopoverAnchor,
  PopoverContent,
  comboboxAnchorProps,
  isAnchorInteraction,
  EmptyHint,
  ListboxOption,
  QueryErrorState,
  Spinner,
} from "@checkstack/ui";
import { useDebouncedValue } from "@checkstack/ui";

export interface UserPickerComboboxProps {
  /**
   * Called when a user is picked from the results. The parent decides what to
   * do (e.g. add them to the team). The combobox clears itself afterwards.
   */
  onSelect: (user: { id: string; name: string; email: string }) => void;
  /** User ids already in the team — filtered out of the result list. */
  excludeUserIds: string[];
  /** Disables the input (e.g. while an add is in flight). */
  disabled?: boolean;
  placeholder?: string;
  id?: string;
}

/**
 * Single-control directory picker for the team add-member flow. Composes
 * `Popover` + `Input` (no Combobox primitive exists) and mirrors
 * `PackageNameCombobox`: a debounced, scrollable result list with a Search
 * icon and an explicit "Searching…" state.
 *
 * Replaces the older two-control (free-text Input + separate Select) pattern,
 * which showed a misleading "No matching users" while the search was still in
 * flight and split one action across two widgets. Search runs against
 * `searchUsers` (gated on teams.read, and further restricted server-side to
 * team administrators) so a team manager without the admin `users.read` rule
 * can still find people to add.
 */
export const UserPickerCombobox: React.FC<UserPickerComboboxProps> = ({
  onSelect,
  excludeUserIds,
  disabled,
  placeholder = "Add a user by name or email",
  id,
}) => {
  const authClient = usePluginClient(AuthApi);
  const [query, setQuery] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const debouncedQuery = useDebouncedValue(query, 300);
  const canSearch = query.trim().length >= 2;

  const searchQuery = authClient.searchUsers.useGatedQuery(
    { query: debouncedQuery },
    { enabled: debouncedQuery.trim().length >= 2 },
  );

  const excluded = new Set(excludeUserIds);
  const results = (readyData(searchQuery) ?? []).filter(
    (u) => !excluded.has(u.id),
  );
  // The displayed query has changed but the debounced query (and thus the
  // result set) has not caught up yet — treat that as "still searching" so we
  // never flash "No matching users" mid-type.
  const isSearching =
    searchQuery.isFetching || (canSearch && debouncedQuery !== query.trim());

  const handleChange = (next: string) => {
    setQuery(next);
    setOpen(next.trim().length >= 2);
  };

  const handlePick = (user: { id: string; name: string; email: string }) => {
    onSelect(user);
    setQuery("");
    setOpen(false);
    inputRef.current?.focus();
  };

  return (
    <Popover open={open && canSearch} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className="flex flex-1 items-center gap-2 rounded-md border border-input bg-surface-inset px-2">
          <Search className="pointer-events-none h-4 w-4 shrink-0 text-muted-foreground" />
          <Input
            ref={inputRef}
            id={id}
            value={query}
            onChange={(e) => handleChange(e.target.value)}
            onFocus={() => {
              if (canSearch) setOpen(true);
            }}
            placeholder={placeholder}
            disabled={disabled}
            autoComplete="off"
            appearance="bare"
            {...comboboxAnchorProps}
          />
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className="w-[--radix-popover-trigger-width] p-0"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => {
          if (isAnchorInteraction(e.target)) e.preventDefault();
        }}
        onFocusOutside={(e) => {
          if (isAnchorInteraction(e.target)) e.preventDefault();
        }}
      >
        <div role="listbox" aria-label="Matching users" className="max-h-72 overflow-y-auto py-1">
          {searchQuery.state === "error" ? (
            <div
              className="px-3 py-4 text-center"
              onMouseDown={(e) => e.preventDefault()}
            >
              <QueryErrorState
                compact
                error={searchQuery.error}
                resource="the user search"
                onRetry={() => void searchQuery.refetch()}
              />
            </div>
          ) : searchQuery.state === "denied" ? (
            <EmptyHint className="justify-center px-3 py-4 text-xs italic">
              You cannot search users.
            </EmptyHint>
          ) : isSearching && results.length === 0 ? (
            <div className="flex justify-center px-3 py-4">
              <Spinner label="Searching…" />
            </div>
          ) : results.length === 0 ? (
            <EmptyHint className="justify-center px-3 py-4 text-xs italic">
              No matching user. People appear here only after their first
              sign-in.
            </EmptyHint>
          ) : (
            results.map((user) => (
              <ListboxOption
                key={user.id}
                // Also gated on `disabled` (defense-in-depth): handlePick closes
                // the popover synchronously so the add-in-flight window is
                // already tiny, but this prevents a double-fire if a future
                // change keeps the list open across the mutation.
                disabled={disabled}
                onSelect={() => handlePick(user)}
                icon={<UserPlus />}
                description={user.email}
                className="rounded-none px-3"
              >
                {user.name}
              </ListboxOption>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
};
