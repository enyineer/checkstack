import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import {
  useReportHomeLastVisit,
  useReportHomeLayout,
  usePluginClient,
} from "@checkstack/frontend-api";
import { TriageApi } from "@checkstack/triage-common";
import { useHomePreferences } from "../hooks/useHomePreferences";
import { sameIds } from "../logic/layout.logic";

/**
 * "Nothing is hidden". One array for good: a new one on every report would
 * change the layout state each time, re-render Home and report again.
 */
const NOTHING_HIDDEN: readonly string[] = [];

/** The path Home lives at. */
const HOME_PATH = "/";

/**
 * Headless (mounted once by the shell): hands the shell the user's saved Home
 * layout (the hidden lower-band sections and how to change them) and the time
 * of their PREVIOUS visit, and records a visit each time Home opens (the
 * route changes to `/`; a reload or a return within a minute is the same
 * visit, see `planHomeVisit`).
 *
 * The shell and the sections that need this (the Changed region) cannot
 * import the triage plugin, so triage reports it through
 * `useReportHomeLayout` / `useReportHomeLastVisit`.
 */
export const HomeStateReporter = () => {
  const { userId, preferences, isLoading } = useHomePreferences();
  const client = usePluginClient(TriageApi);
  const reportLayout = useReportHomeLayout();
  const reportLastVisit = useReportHomeLastVisit();
  const { mutate: savePreferences } = client.setHomePreferences.useMutation({
    toast: { fail: "Could not save your Home layout" },
  });
  const { mutate: recordVisit } = client.recordHomeVisit.useMutation({
    // Stamping a visit changes no read of the plugin (its answer comes back
    // in the response); invalidating would refetch the Home reads that were
    // just loaded, sending each twice per page load.
    invalidatesPluginQueries: false,
  });

  // The toggle shows at once; the server answer replaces it.
  const [optimistic, setOptimistic] = useState<readonly string[] | null>(null);
  const serverHidden = preferences?.hiddenSections;
  useEffect(() => {
    if (optimistic !== null && serverHidden && sameIds({ a: optimistic, b: serverHidden })) {
      setOptimistic(null);
    }
  }, [optimistic, serverHidden]);

  const setHiddenSections = useCallback(
    (ids: readonly string[]) => {
      setOptimistic(ids);
      savePreferences(
        { hiddenSections: [...ids] },
        { onError: () => setOptimistic(null) },
      );
    },
    [savePreferences],
  );

  const hiddenSections = optimistic ?? serverHidden;
  const signedIn = userId !== undefined;
  useEffect(() => {
    // A guest has nothing saved and nothing to save.
    if (!signedIn) {
      reportLayout({
        loaded: true,
        hiddenSections: NOTHING_HIDDEN,
        setHiddenSections: undefined,
      });
      return;
    }
    if (isLoading || hiddenSections === undefined) {
      // Unknown yet (or the read was denied / failed): hide nothing.
      reportLayout({
        loaded: !isLoading,
        hiddenSections: NOTHING_HIDDEN,
        setHiddenSections: isLoading ? undefined : setHiddenSections,
      });
      return;
    }
    reportLayout({ loaded: true, hiddenSections, setHiddenSections });
  }, [signedIn, isLoading, hiddenSections, setHiddenSections, reportLayout]);

  // Record a visit each time Home opens, and expose the previous one for the
  // whole visit. Leaving Home clears nothing: the value is only read on Home.
  const onHome = useLocation().pathname === HOME_PATH;
  const recordedVisit = useRef(false);
  useEffect(() => {
    if (!onHome) {
      recordedVisit.current = false;
      return;
    }
    if (!signedIn) {
      reportLastVisit({ loaded: true, previousVisitAt: null });
      return;
    }
    if (recordedVisit.current) return;
    recordedVisit.current = true;
    reportLastVisit({ loaded: false, previousVisitAt: null });
    recordVisit(
      {},
      {
        onSuccess: ({ previousVisitAt }) =>
          reportLastVisit({ loaded: true, previousVisitAt }),
        // No previous visit is known: say so rather than stay "loading".
        onError: () => reportLastVisit({ loaded: true, previousVisitAt: null }),
      },
    );
  }, [onHome, signedIn, recordVisit, reportLastVisit]);

  return <></>;
};
