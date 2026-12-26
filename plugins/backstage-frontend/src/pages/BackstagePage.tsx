import React from "react";
import { useSettingsSectionShown } from "@checkstack/frontend-api";
import { SettingsPageLayout } from "@checkstack/ui";
import { BackstageLinksSection } from "./BackstageLinksSection";
import { BackstageSetupSection } from "./BackstageSetupSection";

/**
 * Settings > Organization > Backstage: the tab the address names, or the first
 * one the caller may see.
 */
export function BackstagePage(): React.ReactElement {
  const showSetup = useSettingsSectionShown("setup");
  const showLinks = useSettingsSectionShown("links");
  return (
    <SettingsPageLayout width="table" title="Backstage">
      {showSetup && <BackstageSetupSection />}
      {showLinks && <BackstageLinksSection />}
    </SettingsPageLayout>
  );
}
