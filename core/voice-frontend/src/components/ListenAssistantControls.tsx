import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { VoiceApi, type VoiceSpeechStatus } from "@checkstack/voice-common";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Label,
  Toggle,
} from "@checkstack/ui";
import { speechNotices } from "../builder.logic";

type Mode = "keywords" | "assistant";

/**
 * The assistant mode of a listen step: a switch with a short explanation of
 * what the assistant may and may not do, and what is missing on this instance
 * (speech recognition not enabled, no AI connection).
 */
export function ListenAssistantControlsView({
  idPrefix,
  mode,
  onModeChange,
  speech,
}: {
  idPrefix: string;
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  speech: VoiceSpeechStatus | undefined;
}): React.ReactElement {
  const notices = speechNotices({ mode, speech });
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <Toggle
          id={`${idPrefix}-assistant-mode`}
          checked={mode === "assistant"}
          onCheckedChange={(on) => onModeChange(on ? "assistant" : "keywords")}
        />
        <div>
          <Label htmlFor={`${idPrefix}-assistant-mode`}>
            Let the assistant understand other answers
          </Label>
          <p className="mt-1 text-xs text-muted-foreground">
            The phrases below are matched first and need no AI. Only when none
            fits, the assistant reads what the caller said and either picks one
            of this node&apos;s spoken answers or answers a short question, like
            &quot;what is wrong?&quot;, from the problem&apos;s data. It can
            read what the person called may read; it cannot change anything, and
            the only things a call can do are the answers of this node.
          </p>
        </div>
      </div>
      {notices.map((notice) => (
        <Alert
          key={notice.title}
          variant={notice.tone === "warning" ? "warning" : "info"}
        >
          <AlertTitle>{notice.title}</AlertTitle>
          <AlertDescription>{notice.text}</AlertDescription>
        </Alert>
      ))}
    </div>
  );
}

export function ListenAssistantControls(props: {
  idPrefix: string;
  mode: Mode;
  onModeChange: (mode: Mode) => void;
}): React.ReactElement {
  const client = usePluginClient(VoiceApi);
  const status = client.getVoiceStatus.useGatedQuery();
  return (
    <ListenAssistantControlsView
      {...props}
      speech={status.state === "ready" ? status.data.speech : undefined}
    />
  );
}
