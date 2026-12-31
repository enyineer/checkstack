import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  FLOW_LANGUAGE_LABELS,
  VoiceApi,
  voiceSettingsPage,
  type FlowGraph,
  type FlowLanguage,
  type SpeechLibrary,
  type SpeechLibraryEntryStatus,
  type SpeechLibraryPack,
  type VoiceStatus,
} from "@checkstack/voice-common";
import { Download } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  SettingsLink,
} from "@checkstack/ui";
import { downloadSize } from "./speech-format";
import { anyInstalling, InstallControl, PodLine } from "./SpeechLibrarySection";

/**
 * The voice the notice offers for a language: the installable text to speech
 * entry that speaks it with the highest rank of its own metadata.
 */
export function voiceEntryFor({
  entries,
  language,
}: {
  entries: readonly SpeechLibraryEntryStatus[];
  language: FlowLanguage;
}): SpeechLibraryEntryStatus | undefined {
  return entries
    .filter(
      (entry) =>
        entry.meta.kind !== "stt" &&
        entry.meta.setup === "install" &&
        entry.meta.recommendedRank !== undefined &&
        entry.meta.languages.kind !== "depends" &&
        entry.meta.languages.tags.some(
          (tag) => tag.split("-")[0] === language,
        ),
    )
    .toSorted(
      (a, b) => (b.meta.recommendedRank ?? 0) - (a.meta.recommendedRank ?? 0),
    )[0];
}

/**
 * The language pack the notice offers for a language: of the recommended
 * speech recognition, the smallest set of languages that has it (the dedicated
 * pack when there is one).
 */
export function recognitionPackFor({
  library,
  language,
}: {
  library: Pick<SpeechLibrary, "entries" | "recommendedRecognitionId">;
  language: FlowLanguage;
}): { entry: SpeechLibraryEntryStatus; pack: SpeechLibraryPack } | undefined {
  const entry = library.entries.find(
    (candidate) => candidate.meta.id === library.recommendedRecognitionId,
  );
  const pack = entry?.packs
    .filter((candidate) =>
      candidate.languages.some((tag) => tag.split("-")[0] === language),
    )
    .toSorted((a, b) => a.languages.length - b.languages.length)[0];
  return entry && pack ? { entry, pack } : undefined;
}

/** What is missing for calls in the flow's language (nothing for a language that is covered). */
export function missingForLanguage({
  status,
  language,
  listens,
}: {
  status: Pick<VoiceStatus, "languages" | "activeProviderId" | "activeProviderUsesPlatformSpeech">;
  language: FlowLanguage;
  /** The flow has a step that listens to a spoken answer. */
  listens: boolean;
}): { voice: boolean; recognition: boolean } {
  const support = status.languages.find((entry) => entry.language === language);
  // A provider with its own voices (Twilio) speaks and listens itself.
  const platform =
    status.activeProviderUsesPlatformSpeech || status.activeProviderId === null;
  if (language === "en" || !platform || !support)
    return { voice: false, recognition: false };
  return {
    voice: !support.voice,
    recognition: listens && !support.recognition,
  };
}

/**
 * Says at the spot where a flow gets a language that no voice speaks it, or no
 * model understands it, and offers the install. Saving stays possible: it is
 * the call that needs them.
 */
export function FlowLanguageNotice({
  language,
  graph,
}: {
  language: FlowLanguage;
  graph: FlowGraph;
}): React.ReactElement | null {
  const client = usePluginClient(VoiceApi);
  const wanted = language !== "en";
  const library = client.getSpeechLibrary.useGatedQuery(
    {},
    {
      enabled: wanted,
      refetchInterval: (data) =>
        anyInstalling({ library: data }) ? 2000 : 15_000,
    },
  );
  const status = client.getVoiceStatus.useGatedQuery(undefined, {
    enabled: wanted,
    refetchInterval: 15_000,
  });
  const install = client.installSpeechEntry.useGatedMutation({
    toast: {
      ok: "Install started on every server.",
      fail: "Could not install it",
    },
  });
  if (!wanted || status.state !== "ready") return null;
  const missing = missingForLanguage({
    status: status.data,
    language,
    // A step that listens to a spoken answer has spoken answers to offer.
    listens: graph.nodes.some((node) => "intents" in node),
  });
  if (!missing.voice && !missing.recognition) return null;
  const name = FLOW_LANGUAGE_LABELS[language];
  const voice =
    library.state === "ready"
      ? voiceEntryFor({ entries: library.data.entries, language })
      : undefined;
  const recognition =
    library.state === "ready"
      ? recognitionPackFor({ library: library.data, language })
      : undefined;
  const size = recognition
    ? downloadSize({ bytes: recognition.pack.sizeBytes })
    : undefined;
  return (
    <>
      {missing.voice && (
        <Alert tone="warning" data-testid="language-voice-missing">
          <AlertTitle>Calls in {name} need a voice</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>
              You can save the flow. Before it is used, install a voice for{" "}
              {name}
              {voice ? `: ${voice.meta.name}.` : " under "}
              {!voice && (
                <SettingsLink page={voiceSettingsPage} section="speech" />
              )}
            </p>
            {voice && !voice.installed && (
              <InstallControl
                entry={voice}
                variant={voice.variants[0]}
                label={`Install ${voice.meta.name}`}
                canManage={install.allowed}
                busy={install.isPending}
                onInstall={({ acknowledgeLicense }) =>
                  install.mutate({ entryId: voice.meta.id, acknowledgeLicense })
                }
              />
            )}
            {voice?.installed && (
              <ul className="space-y-1.5" aria-label="Install status per server">
                {voice.pods.map((pod) => (
                  <PodLine key={pod.label} pod={pod} />
                ))}
              </ul>
            )}
          </AlertDescription>
        </Alert>
      )}
      {missing.recognition && (
        <Alert tone="warning" data-testid="language-recognition-missing">
          <AlertTitle>Spoken {name} needs speech recognition</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>
              This flow listens to spoken answers. Keys work without it.{" "}
              {recognition ? (
                `The language pack "${recognition.pack.label}" understands ${name}.`
              ) : (
                <>
                  Choose a speech model for many languages under{" "}
                  <SettingsLink page={voiceSettingsPage} section="speech" />.
                </>
              )}
            </p>
            {recognition && !recognition.pack.installed && (
              <Button
                disabled={!install.allowed || install.isPending}
                onClick={() =>
                  install.mutate({
                    entryId: recognition.entry.meta.id,
                    packIds: [recognition.pack.id],
                  })
                }
              >
                <Download className="mr-1.5 size-4" aria-hidden />
                {`Install ${recognition.pack.label}${size === undefined ? "" : ` (${size})`}`}
              </Button>
            )}
            {recognition?.pack.installed && (
              <p className="text-xs">It is being installed.</p>
            )}
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
