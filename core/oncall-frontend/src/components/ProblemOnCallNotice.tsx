import React from "react";
import { BellOff } from "lucide-react";
import {
  readyData,
  usePluginClient,
  type SlotContext,
} from "@checkstack/frontend-api";
import {
  alertSkipText,
  decideProblemAlert,
} from "@checkstack/oncall-common";
import type { ProblemNoticeSlot } from "@checkstack/problems-common";
import { OncallApi } from "../api";

type Problem = SlotContext<typeof ProblemNoticeSlot>["problem"];

const SkippedAlert: React.FC<{ problem: Problem; systemId: string }> = ({
  problem,
  systemId,
}) => {
  const client = usePluginClient(OncallApi);
  const onCall = readyData(
    client.whoIsOnCallForSystem.useGatedQuery({ systemId }),
  );
  const pages = readyData(
    client.listPages.useGatedQuery({ filter: "all", systemId, limit: 200 }),
  );
  // Only what is known: while either read is loading or failed, say nothing.
  if (!onCall?.policy || !pages) return null;
  if (pages.some((page) => page.problemId === problem.id)) return null;
  const decision = decideProblemAlert({
    filter: onCall.policy,
    problem,
    cause: "started",
  });
  if (decision !== "below-severity" && decision !== "other-kind") return null;
  return (
    <p
      className="flex items-start gap-2 text-sm text-muted-foreground"
      data-testid="oncall-skip-notice"
    >
      <BellOff className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      {alertSkipText({ decision, filter: onCall.policy })}
    </p>
  );
};

/** On the problem page: why the on-call policy did not alert for it. */
export const ProblemOnCallNotice: React.FC<
  SlotContext<typeof ProblemNoticeSlot>
> = ({ problem }) => {
  if (!problem.systemId || problem.state === "closed") return null;
  return <SkippedAlert problem={problem} systemId={problem.systemId} />;
};
