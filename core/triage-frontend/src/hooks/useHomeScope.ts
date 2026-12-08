import { useCallback } from "react";
import { useSearchParams } from "react-router";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  TriageApi,
  resolveEffectiveHomePreferences,
  type TriageScope,
} from "@checkstack/triage-common";
import { SCOPE_PARAM } from "../logic/scope.logic";
import { useHomePreferences } from "./useHomePreferences";

/**
 * Home's scope: `?scope=` wins for this visit, else the scope saved on the
 * server, else undefined (the server picks My teams or All). `isLoading` is
 * true while the saved scope is still on its way and the URL names none, so
 * the page renders a neutral state instead of a scope it may have to change.
 *
 * `setScope` puts the choice in the URL (shareable) AND saves it for the
 * user. A `?scope=` link on its own never overwrites the saved choice.
 */
export function useHomeScope(): {
  requested: TriageScope | undefined;
  isLoading: boolean;
  setScope: (scope: TriageScope) => void;
} {
  const [searchParams, setSearchParams] = useSearchParams();
  const { preferences, isLoading } = useHomePreferences();
  const client = usePluginClient(TriageApi);
  const { mutate: save } = client.setHomePreferences.useMutation();

  const urlScope = searchParams.get(SCOPE_PARAM);
  const { scope: requested } = resolveEffectiveHomePreferences({
    saved: preferences,
    urlView: undefined,
    urlScope,
  });

  const setScope = useCallback(
    (scope: TriageScope) => {
      save({ scope });
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous);
        next.set(SCOPE_PARAM, scope);
        return next;
      });
    },
    [save, setSearchParams],
  );
  return {
    requested,
    isLoading: isLoading && requested === undefined,
    setScope,
  };
}
