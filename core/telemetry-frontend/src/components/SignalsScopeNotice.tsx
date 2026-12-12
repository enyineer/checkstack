import { Alert, AlertDescription } from "@checkstack/ui";
import { countLabel } from "@checkstack/common";
import type { StreamScopeResult } from "@checkstack/telemetry-common";

/**
 * The scope line every Signals explorer tab shows above its results: how many
 * streams a multi-stream read covered, and - as a warning - when the selection
 * was cut at the stream cap or some explicitly picked streams were not
 * readable. Pass the `scope` part of any multi-stream read result.
 */
export function SignalsScopeNotice({
  scope,
}: {
  scope: Pick<StreamScopeResult, "streams" | "truncated" | "deniedStreamIds">;
}) {
  const streamCount = scope.streams.length;
  const deniedCount = scope.deniedStreamIds.length;
  if (!scope.truncated && deniedCount === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        Across {streamCount} {streamCount === 1 ? "stream" : "streams"}
      </p>
    );
  }
  return (
    <Alert variant="warning">
      <AlertDescription>
        {scope.truncated &&
          `Showing the first ${countLabel({ count: streamCount, singular: "stream" })} of this selection. Add a system or stream filter to narrow it. `}
        {deniedCount > 0 &&
          `${deniedCount} selected ${deniedCount === 1 ? "stream is" : "streams are"} hidden because you cannot read ${deniedCount === 1 ? "it" : "them"}.`}
      </AlertDescription>
    </Alert>
  );
}
