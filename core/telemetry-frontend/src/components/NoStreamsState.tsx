import { useNavigate } from "react-router";
import { Radio } from "lucide-react";
import { emptyStreamsText, type TelemetrySignal } from "@checkstack/telemetry-common";
import { EmptyState } from "@checkstack/ui";
import { sourceCreateHref } from "../lib/source-editor.logic";
import { CreateStreamButton } from "./CreateStreamButton";

/**
 * The one empty state of a "Logs, metrics and traces" tab when there is no stream of
 * its kind at all. Telling the user to widen the time range or loosen a filter
 * would be wrong: nothing has ever been connected. Creating the stream leads on
 * to its first source.
 */
export function NoStreamsState({ signal }: { signal: TelemetrySignal }) {
  const navigate = useNavigate();
  const { title, description, steps } = emptyStreamsText({ signal });
  return (
    <EmptyState
      icon={<Radio className="h-8 w-8" />}
      title={title}
      description={description}
      steps={[...steps]}
      actions={
        <CreateStreamButton
          signal={signal}
          onCreated={(stream) =>
            void navigate(sourceCreateHref({ signal, streamId: stream.id }))
          }
        />
      }
    />
  );
}
