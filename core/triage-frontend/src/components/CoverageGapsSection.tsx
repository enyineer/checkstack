import React from "react";
import { useGlobalScopeOptional, usePluginClient } from "@checkstack/frontend-api";
import type { HomeSectionContext } from "@checkstack/frontend-api";
import { TriageApi } from "@checkstack/triage-common";
import {
  CollapsedSectionRow,
  SectionCard,
  SectionCardAction,
  SectionCardList,
  SectionCardMessage,
  SectionCardRow,
} from "@checkstack/ui";
import { useHomeScope } from "../hooks/useHomeScope";
import { coverageGapsSummary } from "../logic/coverage-gaps.logic";

const TITLE = "Coverage gaps";

/**
 * Home's "Coverage gaps" (H, lower band): how many systems of the scope lack
 * an owner, health checks or an alert route, each a link to fix them.
 * Nothing renders at zero gaps, while loading or for a caller who may not read
 * it; a failed read says so with a Retry; a partial answer says it may be
 * missing a gap.
 */
export const CoverageGapsSection: React.FC<HomeSectionContext> = ({
  collapsed,
  expand,
}) => {
  const client = usePluginClient(TriageApi);
  const { requested, isLoading: scopeLoading } = useHomeScope();
  const environmentId = useGlobalScopeOptional()?.environmentId;
  const read = client.getCoverageGaps.useGatedQuery(
    { scope: requested, environmentId },
    { enabled: !scopeLoading, staleTime: 60_000 },
  );
  if (read.state === "error") {
    return (
      <SectionCard title={TITLE}>
        <SectionCardMessage
          tone="error"
          action={
            <SectionCardAction onClick={() => void read.refetch()}>
              Retry
            </SectionCardAction>
          }
        >
          Couldn&apos;t load {TITLE}
        </SectionCardMessage>
      </SectionCard>
    );
  }
  if (read.state !== "ready") return null;
  const { items, partial } = read.data;
  if (items.length === 0 && !partial) return null;
  if (collapsed) {
    return (
      <CollapsedSectionRow
        title={TITLE}
        summary={coverageGapsSummary({ items, partial })}
        onExpand={expand}
      />
    );
  }
  return (
    <SectionCard title={TITLE} meta="Systems that lack an owner, checks or an alert route">
      <SectionCardList>
        {items.map((gap) => (
          <SectionCardRow
            key={gap.id}
            to={gap.href}
            title={`${gap.count.toLocaleString("en-US")} ${gap.label}`}
          />
        ))}
      </SectionCardList>
      {partial && (
        <SectionCardMessage>Some gaps could not be counted.</SectionCardMessage>
      )}
    </SectionCard>
  );
};
