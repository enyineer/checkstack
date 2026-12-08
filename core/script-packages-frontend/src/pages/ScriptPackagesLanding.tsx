import React from "react";
import { useSettingsPage, wrapInSuspense } from "@checkstack/frontend-api";
import { ScriptPackagesSettingsPage } from "./ScriptPackagesSettingsPage";
import { SandboxSettingsPage } from "./SandboxSettingsPage";
import { pickLandingBody } from "./landing.logic";

/**
 * `/settings/script-packages`. The route itself carries no access rule: the
 * settings shell gates each section (Packages on `script-packages.manage`,
 * Sandbox on `script-sandbox.manage`), so a caller who may only see the
 * sandbox reaches the page and gets the sandbox policy, not an access-denied
 * packages page.
 */
const LandingContent: React.FC = () => {
  const view = useSettingsPage();
  const body = pickLandingBody({ activeSectionId: view?.activeSectionId });
  return body === "sandbox" ? (
    <SandboxSettingsPage />
  ) : (
    <ScriptPackagesSettingsPage />
  );
};

export const ScriptPackagesLanding = wrapInSuspense(LandingContent);
