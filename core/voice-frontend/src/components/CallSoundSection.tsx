import React from "react";
import { Play, Square } from "lucide-react";
import { CHANGES_SAVED } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  callSoundSettings,
  phoneWav,
  thinkingSoundPcm,
  VoiceApi,
  type PreviewSpeechResult,
} from "@checkstack/voice-common";
import { Button, SettingsForm } from "@checkstack/ui";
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

/** "Hear it": play the thinking sound in the browser. */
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
      {playing ? "Stop" : "Hear it"}
    </Button>
  );
}

/** Whether calls play the thinking sound, and what it sounds like. */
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
    toast: { ok: CHANGES_SAVED, fail: "Could not save the thinking sound" },
  });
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
      </div>
    )
  );
}
