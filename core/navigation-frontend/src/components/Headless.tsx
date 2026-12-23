import { useEffect, useRef } from "react";
import {
  readyData,
  usePageContext,
  usePluginClient,
  useReportDefaultEnvironment,
} from "@checkstack/frontend-api";
import { NavigationApi, navTargetKey } from "@checkstack/navigation-common";
import { useCurrentTarget, useSignedIn } from "../hooks";

/** Wait for the page to settle (and set its runtime label) before recording. */
const RECORD_DELAY_MS = 1500;

/**
 * Records a visit to every page that opts in (`recent` on the route), once
 * per target per arrival, labelled with the page's breadcrumb label.
 */
export function RecentVisitRecorder() {
  const signedIn = useSignedIn();
  const target = useCurrentTarget();
  const page = usePageContext();
  const client = usePluginClient(NavigationApi);
  const recordVisit = client.recordVisit.useMutation();
  const label = page.trail.at(-1);
  const labelRef = useRef(label);
  labelRef.current = label;
  const mutateRef = useRef(recordVisit.mutate);
  mutateRef.current = recordVisit.mutate;
  // A missing or closed page is no visit: "Recent" must not offer it again.
  const key =
    target && page.hasContent ? navTargetKey({ target }) : undefined;
  const targetRef = useRef(target);
  targetRef.current = target;

  useEffect(() => {
    if (!signedIn || key === undefined) return;
    const handle = setTimeout(() => {
      const current = targetRef.current;
      const currentLabel = labelRef.current;
      if (!current || !currentLabel) return;
      mutateRef.current({ target: current, label: currentLabel });
    }, RECORD_DELAY_MS);
    return () => clearTimeout(handle);
  }, [signedIn, key]);

  return null;
}

/** Reports the user's own default environment to the global scope. */
export function UserDefaultEnvironmentReporter() {
  const signedIn = useSignedIn();
  const client = usePluginClient(NavigationApi);
  const preferences = client.getPreferences.useGatedQuery(undefined, {
    enabled: signedIn,
  });
  // No preference (or a failed read) falls back to the platform default.
  const data = readyData(preferences);
  useReportDefaultEnvironment({
    source: "user",
    environmentId: signedIn ? (data?.defaultEnvironmentId ?? undefined) : undefined,
  });
  return null;
}
