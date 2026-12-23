import React from "react";
import { ChevronDown } from "lucide-react";
import {
  accessApiRef,
  useApi,
  readyData,
  usePluginClient,
} from "@checkstack/frontend-api";
import { AuthApi, authAccess } from "@checkstack/auth-common";
import { ProblemsApi, type ProblemDetail } from "@checkstack/problems-common";
import { Button, ResourcePicker, type ResourcePage } from "@checkstack/ui";
import { problemResponderLine } from "../logic/problem-display.logic";

const PAGE_SIZE = 20;

/** Search users a page at a time (full directory for a reader, team-admin search otherwise). */
function useUserSearch(): {
  search: (args: { query: string; offset: number }) => Promise<ResourcePage>;
  remember: Map<string, string>;
} {
  const authClient = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);
  const { allowed: canReadUsers } = accessApi.useAccess(authAccess.users.read);
  const remember = React.useRef(new Map<string, string>()).current;
  const search = React.useCallback(
    async ({
      query,
      offset,
    }: {
      query: string;
      offset: number;
    }): Promise<ResourcePage> => {
      const users = canReadUsers
        ? await authClient.getUsers.call({
            query: query || undefined,
            limit: Math.min(offset + PAGE_SIZE + 1, 500),
          })
        : await authClient.searchUsers.call({ query });
      const items = users.slice(offset, offset + PAGE_SIZE).map((u) => {
        const name = u.name || u.email;
        remember.set(u.id, name);
        return { id: u.id, name: `${name} (${u.email})` };
      });
      return { items, hasMore: users.length > offset + PAGE_SIZE };
    },
    [authClient, canReadUsers, remember],
  );
  return { search, remember };
}

/**
 * The Responder row of the problem page: who is handling the problem and, for
 * a caller the CONTRACT allows (`setProblemResponder` access rule plus the
 * problem's read gate; the gate-fused mutation cannot hand back `mutate`
 * without the verdict), a way to assign or clear them. Without the verdict
 * the row stays read-only text; a failed change toasts and keeps the
 * previous responder on screen (the problem is refetched, never guessed).
 */
export const ResponderControl: React.FC<{
  problem: Pick<ProblemDetail, "id" | "responderUserId" | "responderName" | "state">;
}> = ({ problem }) => {
  const viewerId = readyData(
    usePluginClient(AuthApi).getCurrentUserProfile.useGatedQuery({}),
  )?.id;
  const closed = problem.state === "closed";
  const client = usePluginClient(ProblemsApi);
  const set = client.setProblemResponder.useGatedMutation({
    toast: { ok: "Responder updated", fail: "Failed to change the responder" },
  });
  const { search, remember } = useUserSearch();
  const [editing, setEditing] = React.useState(false);
  // A closed problem has nothing left to handle: the row is read-only.
  const canChange = !set.accessLoading && set.allowed && !closed;

  const resolveSelected = React.useCallback(
    async (ids: string[]) =>
      ids.map((id) => ({
        id,
        name: remember.get(id) ?? null,
        accessible: true,
      })),
    [remember],
  );

  return (
    <div className="flex flex-col items-start gap-2">
      <span data-testid="problem-responder">
        {problemResponderLine({
          responderUserId: problem.responderUserId,
          responderName: problem.responderName,
          viewerId,
          closed,
        })}
      </span>
      {canChange && !editing && (
        // Both actions share one row (they wrap together, never one by one).
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setEditing(true)}
          >
            {problem.responderUserId ? "Change responder" : "Assign responder"}
            {/* It opens a picker in place. */}
            <ChevronDown aria-hidden className="size-3.5" />
          </Button>
          {problem.responderUserId && (
            <Button
              size="sm"
              variant="ghost"
              disabled={set.isPending}
              onClick={() => set.mutate({ id: problem.id, userId: null })}
            >
              Clear responder
            </Button>
          )}
        </div>
      )}
      {canChange && editing && (
        <div className="flex w-full flex-wrap items-center gap-2">
          <div className="w-full max-w-72">
            <ResourcePicker
              noun="person"
              value={problem.responderUserId ?? undefined}
              onChange={(next) => {
                if (typeof next !== "string" || next === "") return;
                set.mutate(
                  { id: problem.id, userId: next },
                  { onSuccess: () => setEditing(false) },
                );
              }}
              search={search}
              resolveSelected={resolveSelected}
              aria-label="Responder"
            />
          </div>
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
};
