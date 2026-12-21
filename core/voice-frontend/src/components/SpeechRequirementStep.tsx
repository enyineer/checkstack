import React from "react";
import { CheckCircle2, Mic } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  evaluateSpeechReadiness,
  formatBytes,
  formatMegabytes,
  VoiceApi,
  type SpeechLibrary,
  type SpeechLibraryEntryStatus,
  type SpeechReadiness,
} from "@checkstack/voice-common";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  LoadingSpinner,
  QueryErrorState,
} from "@checkstack/ui";
import { anyInstalling, InstallControl, PodLine } from "./SpeechLibrarySection";

/** Why the activate control is disabled, in one sentence (undefined when it may be used). */
export function activationBlockReason({
  readiness,
}: {
  readiness: SpeechReadiness | undefined;
}): string | undefined {
  if (readiness === undefined) return "Checking whether a voice is installed.";
  if (readiness.canActivate) return undefined;
  return readiness.state === "installing"
    ? "Wait for the voice to finish installing."
    : "Install a voice first (step above): calls on this provider speak with it.";
}

export interface SpeechRequirementStepViewProps {
  library: SpeechLibrary;
  canManage: boolean;
  busy: boolean;
  onInstall: (args: { entryId: string; acknowledgeLicense: boolean }) => void;
}

/**
 * The required "Install a voice" step shown before the activate control of a
 * provider on which Checkstack speaks. Checkstack vendors no engine: it offers
 * the recommended one with one click and links to the full library.
 */
export function SpeechRequirementStepView({
  library,
  canManage,
  busy,
  onInstall,
}: SpeechRequirementStepViewProps): React.ReactElement {
  const readiness = evaluateSpeechReadiness({ entries: library.entries });
  const recommended: SpeechLibraryEntryStatus | undefined =
    library.entries.find(
      (entry) => entry.meta.id === library.recommendedVoiceId,
    );
  const ready = readiness.canActivate;
  const subject =
    library.entries.find(
      (entry) =>
        entry.meta.id ===
        (readiness.readyEntryIds[0] ?? readiness.installingEntryIds[0]),
    ) ?? recommended;
  const pods = subject?.pods ?? [];

  return (
    <section
      aria-labelledby="install-voice-title"
      data-testid="install-voice-step"
      data-state={readiness.state}
      className="space-y-3 rounded-md border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        {ready ? (
          <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden />
        ) : (
          <Mic className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <h3 id="install-voice-title" className="text-sm font-semibold">
          Step 1: Install a voice
        </h3>
        {ready ? (
          <Badge>Ready</Badge>
        ) : (
          <Badge variant="outline">Required</Badge>
        )}
      </div>

      {ready && (
        <p
          className="text-sm text-muted-foreground"
          data-testid="install-voice-ready"
        >
          {readiness.message}
        </p>
      )}

      {!ready && readiness.state === "no_engine" && (
        <p className="text-sm text-muted-foreground">
          Checkstack ships no voice. Calls on this provider speak with an engine
          you install or connect, so voice calls cannot be activated yet.
          {recommended && (
            <>
              {" "}
              We recommend <strong>{recommended.meta.name}</strong>
              {formatBytes({ bytes: recommended.downloadBytes })
                ? ` (${formatBytes({ bytes: recommended.downloadBytes })})`
                : ""}
              : {recommended.meta.summary} It needs about{" "}
              {formatMegabytes({ mb: recommended.meta.requirements.ramMb })} RAM
              on each server that speaks. For a very small server, the library
              also offers a tiny, robotic voice, or connect your own speech
              server or OpenAI.
            </>
          )}
        </p>
      )}

      {!ready && readiness.state === "installing" && (
        <p className="text-sm text-muted-foreground" role="status">
          {readiness.message}
        </p>
      )}

      {!ready && readiness.state === "failed" && (
        <Alert variant="error">
          <AlertTitle>The voice could not be installed</AlertTitle>
          <AlertDescription className="break-words">
            {readiness.message}
          </AlertDescription>
        </Alert>
      )}

      {pods.length > 0 && (
        <ul className="space-y-1.5" aria-label="Install status per server">
          {pods.map((pod) => (
            <PodLine key={pod.label} pod={pod} />
          ))}
        </ul>
      )}

      {!ready && readiness.state !== "installing" && recommended && (
        <InstallControl
          entry={recommended}
          canManage={canManage}
          busy={busy}
          onInstall={({ acknowledgeLicense }) =>
            onInstall({ entryId: recommended.meta.id, acknowledgeLicense })
          }
        />
      )}
      {!ready && readiness.state === "failed" && recommended === undefined && (
        <p className="text-sm text-muted-foreground">
          Retry from the speech library below.
        </p>
      )}

      <p className="text-xs text-muted-foreground">
        <a href="#speech" className="underline underline-offset-2">
          Browse the full speech library
        </a>{" "}
        for other engines, your own speech server or a cloud option.
      </p>
    </section>
  );
}

/**
 * The step wired to the speech library (polls while an install runs). Returns the
 * verdict for the activate control and the step to render above it.
 */
export function useVoiceRequirement(): {
  readiness: SpeechReadiness | undefined;
  step: React.ReactElement;
} {
  const client = usePluginClient(VoiceApi);
  const status = client.getSpeechLibrary.useGatedQuery(
    {},
    {
      gcTime: 0,
      refetchInterval: (query: {
        state: { data: SpeechLibrary | undefined };
      }) => (anyInstalling({ library: query.state.data }) ? 2000 : 10_000),
    },
  );
  const install = client.installSpeechEntry.useGatedMutation({
    toast: {
      ok: "Install started on every server",
      fail: "Could not install the voice",
    },
  });
  const data = status.state === "ready" ? status.data : undefined;
  const readiness = React.useMemo(
    () =>
      data === undefined
        ? undefined
        : evaluateSpeechReadiness({ entries: data.entries }),
    [data],
  );

  let step: React.ReactElement;
  if (status.state === "error") {
    step = (
      <QueryErrorState
        error={status.error}
        resource="the speech library"
        onRetry={() => void status.refetch()}
      />
    );
  } else if (status.state === "denied") {
    step = (
      <p className="text-sm text-muted-foreground">
        You may not manage the speech providers.
      </p>
    );
  } else if (data) {
    step = (
      <SpeechRequirementStepView
        library={data}
        canManage={install.allowed}
        busy={install.isPending}
        onInstall={({ entryId, acknowledgeLicense }) =>
          install.mutate({ entryId, acknowledgeLicense })
        }
      />
    );
  } else {
    step = <LoadingSpinner />;
  }
  return { readiness, step };
}
