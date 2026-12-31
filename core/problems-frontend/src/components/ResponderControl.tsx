import React from "react";
import { CHANGES_SAVED } from "@checkstack/common";
import {
  accessApiRef,
  useApi,
  readyData,
  usePluginClient,
} from "@checkstack/frontend-api";
import { AuthApi, authAccess } from "@checkstack/auth-common";
import { ProblemsApi, type ProblemDetail } from "@checkstack/problems-common";
import { Button, CancelButton, ResourcePicker, type ResourcePage } from "@checkstack/ui";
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

/** Choose who handles the problem, and save the choice. */
export const ResponderPicker: React.FC<{
  problem: Pick<ProblemDetail, "id" | "responderUserId">;
  /** Called once it is saved, and by Cancel. */
  onDone: () => void;
}> = ({ problem, onDone }) => {
  const set = usePluginClient(ProblemsApi).setProblemResponder.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not change who is handling it" },
  });
  const { search, remember } = useUserSearch();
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
    <div className="flex w-full flex-wrap items-center gap-2">
      <div className="w-full max-w-72">
        <ResourcePicker
          noun="person"
          value={problem.responderUserId ?? null}
          onValueChange={(next) => {
            if (typeof next !== "string" || next === "") return;
            set.mutate({ id: problem.id, userId: next }, { onSuccess: onDone });
          }}
          search={search}
          resolveSelected={resolveSelected}
          ariaLabel="Who handles it"
        />
      </div>
      <CancelButton size="sm" onClick={onDone} />
    </div>
  );
};

/**
 * The Responder row of the problem page: who is handling the problem. Only
 * while somebody is, and only for a caller the CONTRACT allows
 * (`setProblemResponder` access rule plus the problem's read gate; the
 * gate-fused mutation cannot hand back `mutate` without the verdict), it also
 * offers to change that. Taking a problem nobody handles is the action bar's
 * job. A failed change toasts and keeps the previous responder on screen (the
 * problem is refetched, never guessed).
 */
export const ResponderControl: React.FC<{
  problem: Pick<ProblemDetail, "id" | "responderUserId" | "responderName" | "state">;
}> = ({ problem }) => {
  const viewerId = readyData(
    usePluginClient(AuthApi).getCurrentUserProfile.useGatedQuery({}),
  )?.id;
  const closed = problem.state === "closed";
  const release = usePluginClient(ProblemsApi).setProblemResponder.useGatedMutation({
    toast: { ok: "Nobody is handling it now.", fail: "Could not change who is handling it" },
  });
  const [editing, setEditing] = React.useState(false);
  // A closed problem has nothing left to handle: the row is read-only.
  const canChange =
    !release.accessLoading && release.allowed && !closed && !!problem.responderUserId;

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
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            Change
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={release.isPending}
            onClick={() => release.mutate({ id: problem.id, userId: null })}
          >
            Stop handling it
          </Button>
        </div>
      )}
      {canChange && editing && (
        <ResponderPicker problem={problem} onDone={() => setEditing(false)} />
      )}
    </div>
  );
};
