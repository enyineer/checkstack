import { AuthApi, authRoutes } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";

/**
 * Onboarding guard that redirects to onboarding page if no users exist.
 * Skips check if already on onboarding page.
 */
export function OnboardingCheck() {
  const navigate = useNavigate();
  const location = useLocation();
  const authApi = usePluginClient(AuthApi);

  // Redirects only on a ready "needs onboarding"; a failed read redirects
  // nowhere (the neutral fallback).
  const data = readyData(authApi.getOnboardingStatus.useGatedQuery());

  useEffect(() => {
    const onboarding = resolveRoute(authRoutes.routes.onboarding);
    // Skip check if already on onboarding page
    if (location.pathname === onboarding) {
      return;
    }

    if (data?.needsOnboarding) {
      navigate(onboarding, { replace: true });
    }
  }, [data, location.pathname, navigate]);

  return <></>;
}
