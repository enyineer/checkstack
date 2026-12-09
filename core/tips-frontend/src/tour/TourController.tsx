import { useLayoutEffect } from "react";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import { authApiRef } from "@checkstack/auth-frontend/api";
import { LevelProbes } from "./LevelProbes";
import { StepDoneProbes } from "./StepDoneProbes";
import { TourPrompt } from "./TourPrompt";
import { useTourContributions } from "./useTourContributions";
import { resetVerdictsForUser } from "./verdict-store";

const accessApiKeys = new WeakMap<object, number>();
let nextAccessApiKey = 0;

/**
 * A stable number per AccessApi instance. The shell mounts before the auth
 * plugin registers, so the AccessApi starts as a hook-free stub and is later
 * replaced by the real one (which calls hooks). Probes must remount when that
 * happens, or React sees a different hook count.
 */
function useAccessApiKey(): number {
  const accessApi = useApi(accessApiRef);
  let key = accessApiKeys.get(accessApi);
  if (key === undefined) {
    key = nextAccessApiKey++;
    accessApiKeys.set(accessApi, key);
  }
  return key;
}

/**
 * Headless tour host, mounted once by the shell for signed-in people: runs the
 * access probes for every chapter gate and shows the "new for you" prompt.
 * Renders nothing for anonymous visitors.
 */
export function TourController(): React.ReactElement | null {
  const authApi = useApi(authApiRef);
  const userId = authApi.useSession().data?.user?.id;
  const { chapters, stepDone } = useTourContributions();
  const apiKey = useAccessApiKey();

  // Layout effect: runs before the probes' passive effects publish verdicts.
  useLayoutEffect(() => {
    resetVerdictsForUser({ userId });
  }, [userId]);

  if (!userId || chapters.length === 0) return null;
  return (
    <>
      <LevelProbes key={`${userId}:${apiKey}`} chapters={chapters} />
      <StepDoneProbes key={`done:${userId}:${apiKey}`} stepDone={stepDone} />
      <TourPrompt />
    </>
  );
}
