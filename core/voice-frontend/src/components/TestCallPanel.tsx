import React from "react";
import { PhoneCall } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import type { SettingsPageDescriptor } from "@checkstack/common";
import { notificationsSettingsPage } from "@checkstack/notification-common";
import {
  VoiceApi,
  voiceSettingsPage,
  FLOW_LANGUAGE_LABELS,
  type FlowGraph,
  type FlowLanguage,
} from "@checkstack/voice-common";
import { callOutcomeText, callStatusLabel, callTimelineText } from "../call-status.logic";
import {
  Alert,
  AlertDescription,
  Button,
  SettingsLink,
  StatusBadge,
  formatDate,
  Panel,
} from "@checkstack/ui";
import { AssistantDetailsView } from "./AssistantDetailsView";
import type { CallSample } from "./TryConversation";

const ENDED = new Set(["completed", "no_answer", "busy", "failed"]);

/**
 * "Test call": places the CURRENT draft to your own saved number through the
 * active provider and follows its status. Gated by the permission to place
 * test calls; never dials anyone else.
 */
export function TestCallPanel({
  graph,
  language = "en",
  blocked,
  sample,
}: {
  graph: FlowGraph;
  /** The language of the flow. */
  language?: FlowLanguage;
  /** Why the draft cannot be called yet (it has blocking problems). */
  blocked: string | undefined;
  /** The real problem chosen for trying the conversation, when one is. */
  sample?: CallSample;
}): React.ReactElement {
  const client = usePluginClient(VoiceApi);
  const status = client.getVoiceStatus.useGatedQuery();
  const [callId, setCallId] = React.useState<string>();
  const [ended, setEnded] = React.useState(false);

  const place = client.testCall.useGatedMutation({
    toast: { ok: "Calling you now.", fail: "Could not place the test call" },
    onSuccess: ({ callId: id }) => {
      setCallId(id);
      setEnded(false);
    },
  });
  const call = client.getCall.useGatedQuery(
    { callId: callId ?? "" },
    { enabled: callId !== undefined && !ended, refetchInterval: 2000 },
  );
  const record = call.state === "ready" ? call.data : undefined;
  React.useEffect(() => {
    if (record && ENDED.has(record.status)) setEnded(true);
  }, [record]);

  if (!place.allowed) {
    return (
      <p className="text-sm text-muted-foreground">
        You do not have permission to place test calls.
      </p>
    );
  }

  const info = status.state === "ready" ? status.data : undefined;
  // `link`: the settings that solve it, named after the text.
  const problems: {
    text: string;
    link?: { page: SettingsPageDescriptor; section?: string };
  }[] = [];
  if (blocked) problems.push({ text: blocked });
  // Only a provider that speaks with the platform's voices needs one.
  if (info?.activeProviderUsesPlatformSpeech && !info.tts.available) {
    problems.push({
      text: `${info.tts.reason ?? "No voice is ready."} Go to`,
      link: { page: voiceSettingsPage, section: "speech" },
    });
  }
  if (
    language !== "en" &&
    info?.activeProviderUsesPlatformSpeech &&
    info.languages.some((entry) => entry.language === language && !entry.voice)
  ) {
    problems.push({
      text: `No installed voice speaks ${FLOW_LANGUAGE_LABELS[language]}. Install one under`,
      link: { page: voiceSettingsPage, section: "speech" },
    });
  }
  if (info && info.activeProviderId === null) {
    problems.push({
      text: "No phone provider is active. An administrator chooses one under",
      link: { page: voiceSettingsPage, section: "provider" },
    });
  }
  if (info && !info.hasPhoneNumber) {
    problems.push({
      text: "Save your phone number first, under",
      link: { page: notificationsSettingsPage },
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          disabled={
            problems.length > 0 ||
            place.isPending ||
            place.accessLoading ||
            (callId !== undefined && !ended)
          }
          onClick={() => place.mutate({ graph, language, ...sample })}
        >
          <PhoneCall className="mr-1.5 h-4 w-4" aria-hidden />
          {place.isPending ? "Placing the call..." : "Test call"}
        </Button>
        <span className="text-sm text-muted-foreground">
          {sample
            ? `Calls your own saved number with this flow, as it is now, about "${sample.variables["problem.title"]}".`
            : "Calls your own saved number with this flow, as it is now."}
        </span>
      </div>
      {problems.length > 0 && (
        <Alert>
          <AlertDescription>
            <p className="mb-1 font-medium text-foreground">
              The test call is not ready
            </p>
            <ul className="list-disc pl-5">
              {problems.map(({ text, link }) => (
                <li key={text}>
                  {text}
                  {link && (
                    <>
                      {" "}
                      <SettingsLink {...link} />.
                    </>
                  )}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      {record && (
        <Panel surface="inset" className="space-y-2" aria-live="polite">
          <div className="flex items-center gap-2 text-sm">
            <span className="font-medium">Last test call</span>
            <StatusBadge
              status={
                record.status === "completed"
                  ? "up"
                  : ["failed", "busy", "no_answer"].includes(record.status)
                    ? "down"
                    : "neutral"
              }
              size="sm"
              label={callStatusLabel({ status: record.status })}
            />
            {record.outcome && (
              <span className="text-muted-foreground">
                {callOutcomeText({ outcome: record.outcome })}
              </span>
            )}
          </div>
          <ol className="space-y-0.5 text-xs text-muted-foreground">
            {record.timeline.map((entry, index) => (
              <li key={index}>
                {formatDate(new Date(entry.at))}{" "}
                {callTimelineText({ entry })}
                {entry.details && (
                  <div>
                    <AssistantDetailsView details={entry.details} />
                  </div>
                )}
              </li>
            ))}
          </ol>
        </Panel>
      )}
    </div>
  );
}
