import React from "react";
import { Play, Square } from "lucide-react";
import type { PreviewSpeechResult } from "@checkstack/voice-common";
import { Button, FormError } from "@checkstack/ui";

export type PreviewOutcome =
  { ok: true; result: PreviewSpeechResult } | { ok: false; message: string };

/** Plays the audio of a preview (an 8 kHz WAV, base64) and resolves when it ends or is stopped. */
export function playPreview({
  result,
  register,
}: {
  result: Pick<PreviewSpeechResult, "mimeType" | "audioBase64">;
  register: (stop: () => void) => void;
}): Promise<void> {
  return new Promise((resolve) => {
    const audio = new Audio(
      `data:${result.mimeType};base64,${result.audioBase64}`,
    );
    const done = () => resolve();
    audio.addEventListener("ended", done);
    audio.addEventListener("error", done);
    register(() => {
      audio.pause();
      done();
    });
    audio.play().catch(done);
  });
}

/**
 * "Preview": the server speaks the sample sentence (or `text`) with the voice
 * and the browser plays it, so the administrator hears what callers hear.
 */
export function SpeechPreviewButton({
  label = "Preview",
  disabled,
  onPreview,
  testId,
  size = "md",
}: {
  label?: string;
  disabled?: boolean;
  onPreview: () => Promise<PreviewOutcome>;
  testId?: string;
  size?: "sm" | "md";
}): React.ReactElement {
  const [phase, setPhase] = React.useState<"idle" | "preparing" | "playing">(
    "idle",
  );
  const [note, setNote] = React.useState<
    { ok: boolean; text: string } | undefined
  >();
  const stopRef = React.useRef<(() => void) | undefined>(undefined);
  React.useEffect(() => () => stopRef.current?.(), []);

  const run = async () => {
    if (phase === "playing") {
      stopRef.current?.();
      return;
    }
    setPhase("preparing");
    setNote(undefined);
    const outcome = await onPreview();
    if (!outcome.ok) {
      setPhase("idle");
      setNote({ ok: false, text: outcome.message });
      return;
    }
    setNote({
      ok: true,
      text: `Spoken in ${(outcome.result.synthMs / 1000).toFixed(1)} s, ${(outcome.result.durationMs / 1000).toFixed(1)} s of audio.`,
    });
    setPhase("playing");
    await playPreview({
      result: outcome.result,
      register: (stop) => (stopRef.current = stop),
    });
    stopRef.current = undefined;
    setPhase("idle");
  };

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        variant="secondary"
        size={size}
        disabled={disabled === true || phase === "preparing"}
        onClick={() => void run()}
        data-testid={testId}
        data-phase={phase}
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
            : label}
      </Button>
      <span aria-live="polite" className="text-xs text-muted-foreground">
        {note?.ok === false ? null : note?.text}
      </span>
      {note?.ok === false && (
        <FormError className="break-words text-xs">{note.text}</FormError>
      )}
    </span>
  );
}
