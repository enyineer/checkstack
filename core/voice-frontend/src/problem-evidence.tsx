import { extensionScope } from "@checkstack/frontend-api";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { FactList } from "@checkstack/ui";
import {
  phoneProviderProblem,
  pluginMetadata,
  type PhoneCheckStage,
} from "@checkstack/voice-common";

const scope = extensionScope({ plugin: pluginMetadata });

const STAGE_LABELS: Record<PhoneCheckStage, string> = {
  setup: "Phone setup incomplete",
  reach: "Provider cannot be reached",
  "sign-in": "Sign-in rejected",
  call: "Calls refused",
};

/** "Phone calls are not working" evidence: which provider, why, and what it cost. */
export const phoneProviderEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: phoneProviderProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "Provider", value: evidence.providerName },
        { label: "Trouble", value: STAGE_LABELS[evidence.stage] },
        { label: "Reason", value: evidence.reason },
        { label: "Alert calls that failed", value: evidence.failedAlertCalls },
      ]}
    />
  ),
});
