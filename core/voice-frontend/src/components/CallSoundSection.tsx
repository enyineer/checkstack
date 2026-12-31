import React from "react";
import { Play, Square } from "lucide-react";
import { CHANGES_SAVED, userFacingErrorText } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  callSoundSettings,
  FLOW_LANGUAGE_LABELS,
  FLOW_LANGUAGES,
  FlowLanguageSchema,
  phoneWav,
  thinkingSoundPcm,
  VoiceApi,
  type FlowLanguage,
  type PreviewFillerPhrasesResult,
  type PreviewSpeechResult,
} from "@checkstack/voice-common";
import {
  Button,
  FormError,
  FormRow,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsForm,
} from "@checkstack/ui";
import { playPreview } from "./SpeechPreviewButton";

/** Two rounds of the thinking sound, exactly as a caller hears it. */
export async function thinkingSoundPreview(): Promise<
  Pick<PreviewSpeechResult, "mimeType" | "audioBase64">
> {
  const cycle = await thinkingSoundPcm();
  const pcm = new Uint8Array(cycle.byteLength * 2);
  pcm.set(cycle);
  pcm.set(cycle, cycle.byteLength);
  let binary = "";
  for (const byte of phoneWav({ pcm })) binary += String.fromCodePoint(byte);
  return { mimeType: "audio/wav", audioBase64: btoa(binary) };
}

/** "Hear the sound": play the thinking sound in the browser. */
export function HearThinkingSoundButton(): React.ReactElement {
  const [playing, setPlaying] = React.useState(false);
  const stop = React.useRef<(() => void) | undefined>(undefined);
  React.useEffect(() => () => stop.current?.(), []);
  const toggle = async () => {
    if (playing) {
      stop.current?.();
      return;
    }
    setPlaying(true);
    await playPreview({
      result: await thinkingSoundPreview(),
      register: (next) => (stop.current = next),
    });
    stop.current = undefined;
    setPlaying(false);
  };
  return (
    <Button type="button" variant="secondary" onClick={() => void toggle()}>
      {playing ? (
        <Square className="mr-1.5 size-4" aria-hidden />
      ) : (
        <Play className="mr-1.5 size-4" aria-hidden />
      )}
      {playing ? "Stop" : "Hear the sound"}
    </Button>
  );
}

/**
 * "Hear the phrases": the server hands out the prepared audio of the short
 * phrases of one call language and the browser plays it.
 */
export function HearFillerPhrases({
  onPreview,
}: {
  onPreview: (args: {
    language: FlowLanguage;
  }) => Promise<PreviewFillerPhrasesResult>;
}): React.ReactElement {
  const [language, setLanguage] = React.useState<FlowLanguage>("en");
  const [phase, setPhase] = React.useState<"idle" | "preparing" | "playing">(
    "idle",
  );
  const [failure, setFailure] = React.useState<string | undefined>();
  const stop = React.useRef<(() => void) | undefined>(undefined);
  React.useEffect(() => () => stop.current?.(), []);
  const run = async () => {
    if (phase === "playing") {
      stop.current?.();
      return;
    }
    setPhase("preparing");
    setFailure(undefined);
    try {
      const result = await onPreview({ language });
      setPhase("playing");
      await playPreview({ result, register: (next) => (stop.current = next) });
      stop.current = undefined;
    } catch (error) {
      setFailure(
        userFacingErrorText({
          error,
          fallback: "The phrases could not be played.",
        }),
      );
    }
    setPhase("idle");
  };
  return (
    <div className="space-y-2">
      <FormRow label="Language of the phrases" htmlFor="voice-filler-language">
        <Select
          value={language}
          onValueChange={(value) => {
            stop.current?.();
            setLanguage(FlowLanguageSchema.parse(value));
          }}
        >
          <SelectTrigger id="voice-filler-language" className="max-w-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FLOW_LANGUAGES.map((code) => (
              <SelectItem key={code} value={code}>
                {FLOW_LANGUAGE_LABELS[code]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormRow>
      <Button
        type="button"
        variant="secondary"
        disabled={phase === "preparing"}
        onClick={() => void run()}
      >
        {phase === "playing" ? (
          <Square className="mr-1.5 size-4" aria-hidden />
        ) : (
          <Play className="mr-1.5 size-4" aria-hidden />
        )}
        {phase === "preparing"
          ? "Preparing..."
          : phase === "playing"
            ? "Stop"
            : "Hear the phrases"}
      </Button>
      {failure && <FormError className="break-words">{failure}</FormError>}
    </div>
  );
}

/** What a caller hears while waiting: the sound and the short phrases. */
export function CallSoundSection(): React.ReactElement | false {
  const client = usePluginClient(VoiceApi);
  // gcTime: 0 so a warm cache cannot race the one-shot seed in the form.
  const fetched = readyData(
    client.getCallSoundSettings.useGatedQuery(
      {},
      { gcTime: 0, keepOnError: true },
    ),
  );
  const save = client.setCallSoundSettings.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the call sounds" },
  });
  const preview = client.previewFillerPhrases.useGatedMutation({});
  return (
    save.allowed && (
      <div className="mt-4 space-y-3">
        <SettingsForm
          settings={callSoundSettings}
          value={fetched}
          onSave={(value) => save.mutate(value)}
          pending={save.isPending}
          autoSave
        />
        <HearThinkingSoundButton />
        {preview.allowed && (
          <HearFillerPhrases
            onPreview={(input) => preview.mutateAsync(input)}
          />
        )}
      </div>
    )
  );
}
