import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { VoiceApi, type VoiceSpeechStatus } from "@checkstack/voice-common";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Label,
  SettingsLink,
  Toggle,
} from "@checkstack/ui";
import { speechNotices } from "../builder.logic";

type Mode = "keywords" | "assistant";

/**
 * The assistant mode of a listen step: a switch with a short explanation of
 * what the assistant may and may not do, and what is still missing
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
            When no phrase fits, the assistant picks one of the spoken answers
            of this step, or answers a short question such as &quot;what is
            wrong?&quot;. It reads only what the person called may read, and it
            cannot change anything.
          </p>
        </div>
      </div>
      {notices.map((notice) => (
        <Alert
          key={notice.title}
          tone={notice.tone === "warning" ? "warning" : "info"}
        >
          <AlertTitle>{notice.title}</AlertTitle>
          <AlertDescription>
            {notice.text}{" "}
            {notice.steps.map(({ text, page, section }, index) => (
              <React.Fragment key={text}>
                {index > 0 && ", "}
                {text} <SettingsLink page={page} section={section} />
              </React.Fragment>
            ))}
            .
          </AlertDescription>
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
