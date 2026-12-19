import { useLayoutEffect } from "react";
import { useApi } from "@checkstack/frontend-api";
import { authApiRef } from "@checkstack/auth-frontend/api";
import { LevelProbes } from "./LevelProbes";
import { StepDoneProbes } from "./StepDoneProbes";
import { TourPrompt } from "./TourPrompt";
import { useTourContributions } from "./useTourContributions";
import { resetVerdictsForUser } from "./verdict-store";

/**
 * Headless tour host, mounted once by the shell for signed-in people: runs the
 * access probes for every chapter gate and shows the "new for you" prompt.
 * Renders nothing for anonymous visitors.
 */
export function TourController(): React.ReactElement | null {
  const authApi = useApi(authApiRef);
  const userId = authApi.useSession().data?.user?.id;
  const { chapters, stepDone } = useTourContributions();

  // Layout effect: runs before the probes' passive effects publish verdicts.
  useLayoutEffect(() => {
    resetVerdictsForUser({ userId });
  }, [userId]);

  if (!userId || chapters.length === 0) return null;
  return (
    <>
      <LevelProbes key={userId} chapters={chapters} />
      <StepDoneProbes key={`done:${userId}`} stepDone={stepDone} />
      <TourPrompt />
    </>
  );
}
