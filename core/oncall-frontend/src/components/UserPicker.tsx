import React from "react";
import {
  accessApiRef,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { AuthApi, authAccess } from "@checkstack/auth-common";
import { ResourcePicker, type ResourcePage } from "@checkstack/ui";

const PAGE_SIZE = 20;

export interface UserPickerProps {
  id?: string;
  /** `null` while nobody is picked. */
  value: string | null;
  onChange: (userId: string | null, name: string | null) => void;
  /** Users the picker never offers (already in the list). */
  excludeIds?: ReadonlySet<string>;
  /** Names the caller already knows, for showing a selected id. */
  knownNames?: ReadonlyMap<string, string | null>;
  invalid?: boolean;
  "aria-label"?: string;
  "aria-describedby"?: string;
}

/**
 * Pick a Checkstack user. The directory is searched on the server a page at a
 * time: the full user list for someone who may read users, the team-admin
 * directory search for a team manager. Someone who may do neither gets the
 * picker's own error, never an empty list that looks like "no users".
 */
export const UserPicker: React.FC<UserPickerProps> = ({
  id,
  value,
  onChange,
  excludeIds,
  knownNames,
  invalid,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
}) => {
  const authClient = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);
  const { allowed: canReadUsers } = accessApi.useAccess(authAccess.users.read);
  const picked = React.useRef(new Map<string, string>());
  const excludeKey = [...(excludeIds ?? [])].toSorted().join(" ");

  const search = React.useCallback(
    async ({
      query,
      offset,
    }: {
      query: string;
      offset: number;
    }): Promise<ResourcePage> => {
      const excluded = new Set(excludeKey === "" ? [] : excludeKey.split(" "));
      const users = canReadUsers
        ? await authClient.getUsers.call({
            query: query || undefined,
            limit: Math.min(offset + PAGE_SIZE + 1 + excluded.size, 500),
          })
        : await authClient.searchUsers.call({ query });
      const available = users.filter((u) => !excluded.has(u.id));
      const items = available.slice(offset, offset + PAGE_SIZE).map((u) => {
        const name = u.name || u.email;
        picked.current.set(u.id, name);
        return { id: u.id, name: `${name} (${u.email})` };
      });
      return { items, hasMore: available.length > offset + PAGE_SIZE };
    },
    [authClient, canReadUsers, excludeKey],
  );

  const resolveSelected = React.useCallback(
    async (ids: string[]) =>
      ids.map((userId) => ({
        id: userId,
        name: picked.current.get(userId) ?? knownNames?.get(userId) ?? null,
        accessible: true,
      })),
    [knownNames],
  );

  return (
    <ResourcePicker
      id={id}
      noun="person"
      value={value}
      onValueChange={(next) => {
        const userId =
          typeof next === "string" && next !== "" ? next : null;
        onChange(userId, userId ? (picked.current.get(userId) ?? null) : null);
      }}
      search={search}
      resolveSelected={resolveSelected}
      invalid={invalid}
      ariaLabel={ariaLabel}
      ariaDescribedBy={ariaDescribedBy}
    />
  );
};
