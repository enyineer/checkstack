import React from "react";
import {
  useSettingsSectionShown,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { SettingsPageLayout, SettingsSection } from "@checkstack/ui";
import { AssistantSection } from "../components/AssistantSection";
import { CallSoundSection } from "../components/CallSoundSection";
import { CallHistorySection } from "../components/CallHistorySection";
import { CallFlowsSection } from "../components/CallFlowsSection";
import { PronunciationsSection } from "../components/PronunciationsSection";
import { ProviderSection } from "../components/ProviderSection";
import { SpeechLibrarySection } from "../components/SpeechLibrarySection";

const SettingsContent: React.FC = () => {
  const showFlows = useSettingsSectionShown("flows");
  const showProvider = useSettingsSectionShown("provider");
  const showSpeech = useSettingsSectionShown("speech");
  const showPronunciations = useSettingsSectionShown("pronunciations");
  const showAssistant = useSettingsSectionShown("assistant");
  const showRetention = useSettingsSectionShown("retention");

  return (
    <SettingsPageLayout title="Voice calls">
      <div className="space-y-4">
        {showProvider && (
          <SettingsSection
            id="provider"
            title="Phone provider"
            description="The service that places the calls."
          >
            <ProviderSection />
          </SettingsSection>
        )}

        {showFlows && (
          <SettingsSection
            id="flows"
            title="Call flows"
            description="What people hear when Checkstack calls, and what happens when they press a key. Calls use the default flow unless an escalation policy picks another one. The default of a team wins over the default for everyone."
          >
            <CallFlowsSection />
          </SettingsSection>
        )}

        {showSpeech && (
          <SettingsSection
            id="speech"
            title="Voices"
            description="How calls speak, and how they understand spoken answers."
          >
            <SpeechLibrarySection />
          </SettingsSection>
        )}

        {showPronunciations && (
          <SettingsSection
            id="pronunciations"
            title="Pronunciations"
            description="How calls say words of your own, such as product and team names."
          >
            <PronunciationsSection />
          </SettingsSection>
        )}

        {showAssistant && (
          <SettingsSection
            id="assistant"
            title="Assistant"
            description="Which AI connection calls use to write speech and understand spoken answers, what callers hear while it thinks and whether they may interrupt."
          >
            <AssistantSection />
            <CallSoundSection />
          </SettingsSection>
        )}

        {showRetention && (
          <SettingsSection
            id="retention"
            title="Call history"
            description="Finished calls are deleted after this time."
          >
            <CallHistorySection />
          </SettingsSection>
        )}
      </div>
    </SettingsPageLayout>
  );
};

export const VoiceSettingsPage = wrapInSuspense(SettingsContent);
